import {readFile} from "node:fs/promises";
import path from "node:path";
import React from "react";
import {ImageResponse} from "next/og";
import sharp, {OverlayOptions} from "sharp";
import {tPreviewTile} from "@/utils/previewTiles";

// Server side only: draws the image of the link previews with the look of the media cards of the site
export const PREVIEW_WIDTH = 1280;
export const PREVIEW_HEIGHT = 720;
const BAR_HEIGHT = 28;
const GAP = 4;
const TIMEOUT_MS = 5000;
const JPEG_QUALITY = 90;
const BLACK = "#212121";
// Same colors and order as components/Colors.tsx
const COLORS = ["#FFD600", "#FFA5F5", "#00F475", "#747AF5", "#AEF0FF", "#FF4742"];
// The capitals of the condensed font are about this wide, compared to the font size
const LETTER_WIDTH = 0.42;

type tBox = {left: number, top: number, width: number, height: number};

const readPublic = (file: string) => readFile(path.join(process.cwd(), "public", file));

let assets: Promise<{noise: Buffer, condensed: Buffer, hairline: Buffer}> | undefined;

function loadAssets() {
    assets ??= (async () => ({
        // .custom-noise: brightness 125%, contrast 150%, opacity 40%. The opacity is a move towards the mid gray, that the overlay
        // leaves unchanged: sharp darkens the image when the layer itself is transparent
        noise: await sharp(await readPublic("noise.png")).removeAlpha().linear(0.75, 51).png().toBuffer(),
        condensed: await readPublic("fonts/FTCalhern/FTCalhern-CondensedRegular.woff"),
        hairline: await readPublic("fonts/FTCalhern/FTCalhern-Hairline.woff"),
    }))().catch((error) => {
        assets = undefined;
        throw error;
    });
    return assets;
}

/** One picture takes everything, two are side by side, the first of three takes the left half, four make a grid.
 * Portraits are always side by side: the faces would be cut in a grid. */
function getBoxes(tiles: tPreviewTile[]): tBox[] {
    const count = tiles.length;
    const fullHeight = PREVIEW_HEIGHT - BAR_HEIGHT;
    if (count > 1 && tiles.every((tile) => tile.portrait)) {
        const column = Math.floor((PREVIEW_WIDTH - GAP * (count - 1)) / count);
        return tiles.map((_, i) => ({left: i * (column + GAP), top: 0, width: i === count - 1 ? PREVIEW_WIDTH - i * (column + GAP) : column, height: fullHeight}));
    }
    const width = (PREVIEW_WIDTH - GAP) / 2;
    const height = (fullHeight - GAP) / 2;
    const right = width + GAP;
    const bottom = height + GAP;

    if (count === 1)
        return [{left: 0, top: 0, width: PREVIEW_WIDTH, height: fullHeight}];
    if (count === 2)
        return [0, right].map((left) => ({left, top: 0, width, height: fullHeight}));
    if (count === 3)
        return [{left: 0, top: 0, width, height: fullHeight}, {left: right, top: 0, width, height}, {left: right, top: bottom, width, height}];
    return [0, bottom].flatMap((top) => [0, right].map((left) => ({left, top, width, height})));
}

/** The original TMDB pictures weigh several MB */
function resizedUrl(url: string, box: tBox) {
    return url.replace(/\/t\/p\/\w+\//, `/t/p/${box.width > 780 || box.height > 440 ? "w1280" : "w780"}/`);
}

async function loadPicture({image, portrait}: tPreviewTile, box: tBox): Promise<OverlayOptions | undefined> {
    if (!image)
        return undefined;
    try {
        const res = await fetch(portrait ? image.replace(/\/t\/p\/\w+\//, "/t/p/w500/") : resizedUrl(image, box), {signal: AbortSignal.timeout(TIMEOUT_MS)});
        if (!res.ok)
            return undefined;
        const input = await sharp(Buffer.from(await res.arrayBuffer()))
            .resize(box.width, box.height, {fit: "cover", position: portrait ? "top" : "centre"}).removeAlpha().toBuffer();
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

/** complete: every picture could be loaded, the image can be kept */
export async function drawPreview(tiles: tPreviewTile[]): Promise<{image: Buffer, complete: boolean}> {
    const {noise, condensed, hairline} = await loadAssets();
    const boxes = getBoxes(tiles);
    const pictures = (await Promise.all(tiles.map((tile, i) => loadPicture(tile, boxes[i])))).filter((picture) => !!picture);

    // Without any media, the colors take the whole image
    const barHeight = tiles.length ? BAR_HEIGHT : PREVIEW_HEIGHT;
    const stripe = PREVIEW_WIDTH / COLORS.length;
    const bar = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${PREVIEW_WIDTH}" height="${barHeight}" shape-rendering="crispEdges">${
        COLORS.map((color, i) => `<rect x="${Math.round(i * stripe)}" width="${Math.ceil(stripe) + 1}" height="${barHeight}" fill="${color}"/>`).join("")}</svg>`);

    const layers: OverlayOptions[] = [...pictures,
        {input: bar, left: 0, top: PREVIEW_HEIGHT - barHeight},
        {input: noise, tile: true, blend: "overlay"}];

    if (tiles.length) {
        const large = tiles.length === 1;
        // Every title has the same size, like the cards of the site
        const size = Math.min(...tiles.map((tile, i) => getTitleLayout(tile, boxes[i], large).size));
        const titles = new ImageResponse(<div style={{display: "flex", width: "100%", height: "100%"}}>
            {tiles.map((tile, i) => <TileTitle key={i} tile={tile} box={boxes[i]} large={large} size={size}/>)}
        </div>, {
            width: PREVIEW_WIDTH,
            height: PREVIEW_HEIGHT,
            fonts: [{name: "Condensed", data: condensed}, {name: "Hairline", data: hairline}],
        });
        layers.push({input: Buffer.from(await titles.arrayBuffer()), left: 0, top: 0});
    }

    const image = await sharp({create: {width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT, channels: 3, background: BLACK}})
        .composite(layers).jpeg({quality: JPEG_QUALITY}).toBuffer();
    return {image, complete: tiles.length > 0 && pictures.length === tiles.length};
}
