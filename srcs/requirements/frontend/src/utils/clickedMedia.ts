import {iMedia} from "@/types/media";

/** How long (ms) a click is remembered: the page may take time to open. */
const MAX_AGE = 15000;
const MEDIA_PATH = /^(movies|series)\/\d+$/;

let lastClick: {key: string, image?: string, time: number} | undefined;

export function getMediaPath(media: Pick<iMedia, "type" | "id">) {
    return `${media.type}/${media.id}`;
}

export function getEpisodeKey(serieId: string | number, season: number, episode: number) {
    return `series/${serieId}/${season}/${episode}`;
}

/** The small image of what was clicked: already loaded, it's displayed in the hero until the large one is there. */
export function getClickedImage(key: string) {
    return lastClick?.key === key && performance.now() - lastClick.time < MAX_AGE ? lastClick.image : undefined;
}

/** Remembers the media clicked, with its image: the one of the link, or of the block around it that has its key (data-media). */
function onClick(e: MouseEvent) {
    const clicked = e.target as Element;

    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || clicked.closest("[data-context-menu]"))
        return;
    const link = clicked.closest("a");
    const block = clicked.closest<HTMLElement>("[data-media]");
    const path = link ? new URL(link.href).pathname.slice(1) : undefined;
    // a button of a block can open its media too, but a link to something else doesn't
    const key = path === undefined ? block?.dataset.media : MEDIA_PATH.test(path) ? path : undefined;

    if (!key)
        return;
    const image = link?.querySelector("img") ?? block?.querySelector("img");
    lastClick = {key, image: image?.naturalWidth ? image.currentSrc : undefined, time: performance.now()};
}

function onPopState() {
    lastClick = undefined;
}

export function listenToMediaClicks() {
    document.addEventListener("click", onClick, {capture: true});
    window.addEventListener("popstate", onPopState);
    return () => {
        document.removeEventListener("click", onClick, {capture: true});
        window.removeEventListener("popstate", onPopState);
    };
}
