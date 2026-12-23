import {readFile} from "node:fs/promises";
import path from "node:path";
import React from "react";
import {ImageResponse} from "next/og";
import sharp, {OverlayOptions} from "sharp";
import HypertubeLogo from "@/components/HypertubeLogo";
import {API_INTERNAL_URL} from "@/utils/linkPreview";
import {tUserColor} from "@/types/user";
import {tPreview, tPreviewProfile, tPreviewSearch, tPreviewTile} from "@/utils/previewTiles";

// Server side only: draws the image of the link previews with the look of the media cards of the site
export const PREVIEW_WIDTH = 1280;
export const PREVIEW_HEIGHT = 720;
const BAR_HEIGHT = 28;
const TIMEOUT_MS = 5000;
const JPEG_QUALITY = 90;
const BLACK = "#212121";
// Same colors and order as components/Colors.tsx
const COLORS: Record<tUserColor, string> = {yellow: "#FFD600", pink: "#FFA5F5", green: "#00F475", purple: "#747AF5", blue: "#AEF0FF", red: "#FF4742"};
// The capitals of the condensed font are about this wide, compared to the font size
const LETTER_WIDTH = 0.42;
// Cards under the search bar, same layout as the search page, or under the logo
const CARDS_MARGIN = 40;
const CARDS_GAP = 24;
const HEADER_BOTTOM = 222;
const CARDS_TOP = HEADER_BOTTOM + 32;
const CARDS_BOTTOM = 32;
const CARD_RADIUS = 8;
// User: smaller cards, the picture and the texts take more room
const PROFILE_COLUMNS = 3;
const PROFILE_CARDS_TOP = 396;
const PROFILE_PICTURE_HEIGHT = 316;
const PROFILE_GAP = 48;
const PERSON_WIDTH = 500;
const WIDE_STRIP = 3;
const STRIP_POSITION = 0.2;
const PLACEHOLDER_COLOR = "#878787";

type tBox = {left: number, top: number, width: number, height: number};

const readPublic = (file: string) => readFile(path.join(process.cwd(), "public", file));

let assets: Promise<{noise: Buffer, condensed: Buffer, hairline: Buffer, light: Buffer}> | undefined;

function loadAssets() {
    assets ??= (async () => ({
        // .custom-noise: brightness 125%, contrast 150%, opacity 40%. The opacity is a move towards the mid gray, that the overlay
        // leaves unchanged: sharp darkens the image when the layer itself is transparent
        noise: await sharp(await readPublic("noise.png")).removeAlpha().linear(0.75, 51).png().toBuffer(),
        condensed: await readPublic("fonts/FTCalhern/FTCalhern-CondensedRegular.woff"),
        light: await readPublic("fonts/FTCalhern/FTCalhern-Light.woff"),
        hairline: await readPublic("fonts/FTCalhern/FTCalhern-Hairline.woff"),
    }))().catch((error) => {
        assets = undefined;
        throw error;
    });
    return assets;
}

/** The cards under the search bar or the logo share the width, the ones under a profile keep the size of three cards. */
function getCardBoxes(count: number, profile: boolean): tBox[] {
    const columns = profile ? PROFILE_COLUMNS : count;
    const top = profile ? PROFILE_CARDS_TOP : CARDS_TOP;
    const width = Math.floor((PREVIEW_WIDTH - CARDS_MARGIN * 2 - CARDS_GAP * (columns - 1)) / columns);
    return Array.from({length: count}, (_, i) => ({left: CARDS_MARGIN + i * (width + CARDS_GAP), top, width, height: PREVIEW_HEIGHT - BAR_HEIGHT - CARDS_BOTTOM - top}));
}

/** The original TMDB pictures weigh several MB */
function resizedUrl(url: string, box: tBox) {
    return url.replace(/\/t\/p\/\w+\//, `/t/p/${box.width > 780 || box.height > 440 ? "w1280" : "w780"}/`);
}

async function loadPicture({image, portrait}: tPreviewTile, box: tBox, radius: number): Promise<OverlayOptions | undefined> {
    if (!image)
        return undefined;
    try {
        const res = await fetch(portrait ? image.replace(/\/t\/p\/\w+\//, "/t/p/w500/") : resizedUrl(image, box), {signal: AbortSignal.timeout(TIMEOUT_MS)});
        if (!res.ok)
            return undefined;
        const data = Buffer.from(await res.arrayBuffer());
        const {width = 0, height = 0} = await sharp(data).metadata();
        // Wide strips are cut a bit above the middle, where the faces are
        const strip = !portrait && box.width / box.height > WIDE_STRIP;
        const cropped = strip ? Math.min(height, Math.round(width * box.height / box.width)) : height;
        const picture = await sharp(data).extract({left: 0, top: Math.round((height - cropped) * STRIP_POSITION), width, height: cropped})
            .resize(box.width, box.height, {fit: "cover", position: portrait ? "top" : "centre"}).removeAlpha().toBuffer();
        const input = radius ? await sharp(picture).composite([{blend: "dest-in", input: Buffer.from(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}"><rect width="100%" height="100%" rx="${radius}"/></svg>`)}]).png().toBuffer() : picture;
        return {input, left: box.left, top: box.top};
    } catch {
        return undefined;
    }
}

function getTitleLayout(tile: tPreviewTile, box: tBox, large: boolean) {
    const yearSize = large ? 36 : 24;
    const padding = large ? 48 : 20;
    const yearWidth = tile.year ? yearSize * 2.5 : 0;
    const titleWidth = box.width - padding * 2 - yearWidth * 2;
    // Smaller until it fits on one line, then on two lines
    const size = Math.round(Math.min(large ? 128 : 60, Math.max(large ? 72 : 40, titleWidth / (tile.title.length * LETTER_WIDTH))));
    return {yearSize, padding, yearWidth, titleWidth, size};
}

/** The name of a person is the main title of their preview */
function getPersonSize({title}: tPreviewTile, box: tBox) {
    return Math.round(Math.min(110, Math.max(64, (box.width - 40) / (title.length * LETTER_WIDTH))));
}

function TileTitle({tile, box, large, size}: {tile: tPreviewTile, box: tBox, large: boolean, size: number}) {
    const {yearSize, padding, yearWidth, titleWidth} = getTitleLayout(tile, box, large);

    return (<div style={{position: "absolute", ...box, display: "flex", alignItems: "flex-end", justifyContent: "center", padding: `0 ${padding}px ${large ? 28 : 14}px`}}>
        <div style={{position: "absolute", left: 0, top: 0, width: box.width, height: box.height, opacity: 0.9, backgroundImage: `linear-gradient(to top, ${BLACK}, rgba(33, 33, 33, 0) 50%)`}}/>
        <div style={{display: "flex", alignItems: "flex-start", color: "white", paddingLeft: yearWidth}}>
            <div style={{display: "block", maxWidth: titleWidth, lineClamp: 2, textAlign: "center", textTransform: "uppercase", fontFamily: "Condensed", fontSize: size, lineHeight: 1, letterSpacing: "0.025em"}}>{tile.title}</div>
            {tile.year && <div style={{display: "flex", width: yearWidth, paddingLeft: yearSize / 4, fontFamily: "Hairline", fontSize: yearSize, lineHeight: 1.2}}>{tile.year}</div>}
        </div>
    </div>);
}

function SearchBar({text, placeholder}: tPreviewSearch) {
    const width = PREVIEW_WIDTH - CARDS_MARGIN * 2;
    const crossSize = 56;
    const textWidth = placeholder ? width : width - crossSize - CARDS_GAP;
    const size = Math.round(Math.min(150, Math.max(80, textWidth / (text.length * LETTER_WIDTH))));

    return (<div style={{position: "absolute", left: CARDS_MARGIN, top: 0, width, height: HEADER_BOTTOM, display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: 16, borderBottom: "2px solid white"}}>
        <div style={{display: "block", maxWidth: textWidth, lineClamp: 1, textTransform: "uppercase", fontFamily: "Condensed", fontSize: size, lineHeight: 1.2, letterSpacing: "0.025em", color: placeholder ? PLACEHOLDER_COLOR : "white"}}>{text}</div>
        {!placeholder && <svg width={crossSize} height={crossSize} viewBox="0 0 36 36" fill="none">
            <line x1="9.3" y1="9.3" x2="27.3" y2="27.3" stroke="white"/>
            <line x1="27.3" y1="9.3" x2="9.3" y2="27.3" stroke="white"/>
        </svg>}
    </div>);
}

/** As wide as the cards and stretched in height, like on the home page */
function Logo() {
    const width = PREVIEW_WIDTH - CARDS_MARGIN * 2;
    const height = HEADER_BOTTOM - CARDS_MARGIN;
    const logo = HypertubeLogo({width, height});

    // The CSS variables of the site don't exist here: the color is set on the shapes
    return (<div style={{position: "absolute", left: CARDS_MARGIN, top: CARDS_MARGIN, display: "flex"}}>
        {React.cloneElement(logo, {}, React.Children.map(logo.props.children, (shape) => React.cloneElement(shape, {fill: "white"})))}
    </div>);
}

/** The portrait on the left, in the middle of the image without any media, and the medias on top of each other on the right */
function getPersonBoxes(count: number): {portrait: tBox, medias: tBox[]} {
    const height = PREVIEW_HEIGHT - BAR_HEIGHT - CARDS_BOTTOM - CARDS_MARGIN;
    const left = CARDS_MARGIN + PERSON_WIDTH + CARDS_GAP;
    const mediaHeight = Math.floor((height - CARDS_GAP * (count - 1)) / count);
    return {
        portrait: {left: count ? CARDS_MARGIN : (PREVIEW_WIDTH - PERSON_WIDTH) / 2, top: CARDS_MARGIN, width: PERSON_WIDTH, height},
        medias: Array.from({length: count}, (_, i) => ({left, top: CARDS_MARGIN + i * (mediaHeight + CARDS_GAP), width: PREVIEW_WIDTH - CARDS_MARGIN - left, height: mediaHeight})),
    };
}

/** The circle of the picture of a user. In the middle of the image without any card. */
function getPictureBox(hasCards: boolean): tBox {
    const size = PROFILE_PICTURE_HEIGHT;
    return {left: CARDS_MARGIN, top: hasCards ? CARDS_MARGIN : Math.round((PREVIEW_HEIGHT - BAR_HEIGHT - size) / 2), width: size, height: size};
}

/** The uploaded pictures are served by the API, the others come from the account the user signed in with. */
function getPictureUrl(url: string) {
    return url.startsWith("/") ? new URL(url, API_INTERNAL_URL).href : url;
}

/** The picture of the profile, or else its color */
async function loadProfilePicture({picture, color}: tPreviewProfile, box: tBox): Promise<{layer: OverlayOptions, loaded: boolean}> {
    const rx = box.width / 2;
    const loaded = picture ? await loadPicture({title: "", image: getPictureUrl(picture), portrait: true}, box, rx) : undefined;
    const background = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}"><rect width="100%" height="100%" rx="${rx}" fill="${COLORS[color]}"/></svg>`);
    return {layer: loaded ?? {input: background, left: box.left, top: box.top}, loaded: !!loaded};
}

function Profile({profile, box, initials}: {profile: tPreviewProfile, box: tBox, initials: boolean}) {
    const {name, since, stats} = profile;
    const left = box.left + box.width + PROFILE_GAP;
    const width = PREVIEW_WIDTH - CARDS_MARGIN - left;
    const size = Math.round(Math.min(120, Math.max(64, width / (name.length * LETTER_WIDTH))));

    return (<div style={{display: "flex"}}>
        <div style={{position: "absolute", ...box, display: "flex", alignItems: "center", justifyContent: "center", border: "2px solid white", borderRadius: box.width / 2,
            color: BLACK, fontFamily: "Condensed", fontSize: 150, textTransform: "uppercase"}}>{initials ? name.slice(0, 2) : ""}</div>
        <div style={{position: "absolute", left, top: box.top, width, height: box.height, display: "flex", flexDirection: "column", justifyContent: "center", color: "white"}}>
            <div style={{display: "block", maxWidth: width, lineClamp: 1, textTransform: "uppercase", fontFamily: "Condensed", fontSize: size, lineHeight: 1.1, letterSpacing: "0.025em"}}>{name}</div>
            <div style={{display: "flex", fontFamily: "Light", fontSize: 26, lineHeight: 1.4, textTransform: "uppercase"}}>{since}</div>
            <div style={{display: "flex", marginTop: 22}}>
                {stats.map(({label, value}) => <div key={label} style={{display: "flex", flexDirection: "column", marginRight: 44}}>
                    <div style={{display: "flex", fontFamily: "Condensed", fontSize: 60, lineHeight: 1}}>{String(value)}</div>
                    <div style={{display: "flex", fontFamily: "Light", fontSize: 24, lineHeight: 1.3}}>{label}</div>
                </div>)}
            </div>
        </div>
    </div>);
}

/** complete: every picture could be loaded, the image can be kept */
export async function drawPreview({tiles: medias, search, profile, person, logo}: tPreview): Promise<{image: Buffer, complete: boolean}> {
    const {noise, condensed, hairline, light} = await loadAssets();
    const cards = !!search || !!logo || !!profile || !!person;
    const personBoxes = person && getPersonBoxes(medias.length);
    // The person is a card like the others, in first position
    const tiles = person ? [person, ...medias] : medias;
    const boxes = personBoxes ? [personBoxes.portrait, ...personBoxes.medias] : cards ? getCardBoxes(tiles.length, !!profile) : [{left: 0, top: 0, width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT - BAR_HEIGHT}];
    const pictureBox = profile && getPictureBox(tiles.length > 0);
    const [loadedPictures, profilePicture] = await Promise.all([
        Promise.all(tiles.map((tile, i) => loadPicture(tile, boxes[i], cards ? CARD_RADIUS : 0))),
        pictureBox && loadProfilePicture(profile, pictureBox)]);
    const pictures = loadedPictures.filter((picture) => !!picture);

    // Without any media, the colors take the whole image
    const barHeight = tiles.length || cards ? BAR_HEIGHT : PREVIEW_HEIGHT;
    const colors = Object.values(COLORS);
    const stripe = PREVIEW_WIDTH / colors.length;
    const bar = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${PREVIEW_WIDTH}" height="${barHeight}" shape-rendering="crispEdges">${
        colors.map((color, i) => `<rect x="${Math.round(i * stripe)}" width="${Math.ceil(stripe) + 1}" height="${barHeight}" fill="${color}"/>`).join("")}</svg>`);

    const layers: OverlayOptions[] = [...pictures, ...(profilePicture ? [profilePicture.layer] : []),
        {input: bar, left: 0, top: PREVIEW_HEIGHT - barHeight},
        {input: noise, tile: true, blend: "overlay"}];

    if (tiles.length || cards) {
        const large = tiles.length === 1 && !cards;
        // Every title has the same size, like the cards of the site
        const size = Math.min(...medias.map((tile, i) => getTitleLayout(tile, boxes[person ? i + 1 : i], large).size));
        const titles = new ImageResponse(<div style={{display: "flex", width: "100%", height: "100%"}}>
            {search && <SearchBar {...search}/>}
            {logo && <Logo/>}
            {pictureBox && <Profile profile={profile} box={pictureBox} initials={!profilePicture?.loaded}/>}
            {tiles.map((tile, i) => <TileTitle key={i} tile={tile} box={boxes[i]} large={large} size={tile === person ? getPersonSize(tile, boxes[i]) : size}/>)}
            {cards && boxes.map((box, i) => <div key={i} style={{position: "absolute", ...box, border: "2px solid white", borderRadius: CARD_RADIUS}}/>)}
        </div>, {
            width: PREVIEW_WIDTH,
            height: PREVIEW_HEIGHT,
            fonts: [{name: "Condensed", data: condensed}, {name: "Hairline", data: hairline}, {name: "Light", data: light}],
        });
        layers.push({input: Buffer.from(await titles.arrayBuffer()), left: 0, top: 0});
    }

    const image = await sharp({create: {width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT, channels: 3, background: BLACK}})
        .composite(layers).jpeg({quality: JPEG_QUALITY}).toBuffer();
    return {image, complete: (tiles.length > 0 || !!profile) && pictures.length === tiles.length && (!profile?.picture || !!profilePicture?.loaded)};
}
