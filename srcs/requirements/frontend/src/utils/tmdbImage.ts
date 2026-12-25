const TMDB_IMAGE = /(image\.tmdb\.org\/t\/p\/)\w+\//;
/** The widths TMDB serves for every kind of image, then "original". */
const WIDTHS = [185, 300, 500, 780, 1280];
/** The first image is never larger: it has to be there quickly, even with a slow connection. */
const MAX_PREVIEW_WIDTH = 780;
/** Smaller than its place, but still sharp enough when it's the only one loaded. */
const PREVIEW_RATIO = 0.75;
/** An image a bit smaller than its place isn't noticeable, and the next size is much heavier. */
const TOLERANCE = 0.85;
/** How long (ms) the small image can take with a good connection. */
const GOOD_DURATION = 1000;

type tConnection = {effectiveType?: string, saveData?: boolean};

export function isTmdbImage(url: string) {
    return TMDB_IMAGE.test(url);
}

function resize(url: string, width: number) {
    const size = WIDTHS.find((w) => w >= width * TOLERANCE);
    return url.replace(TMDB_IMAGE, `$1${size ? `w${size}` : "original"}/`);
}

/** The width asked to TMDB, to compare two urls of the same image. */
export function getUrlWidth(url: string) {
    const size = url.match(/\/t\/p\/w(\d+)\//);
    return size ? Number(size[1]) : Infinity;
}

/** The small image, displayed first. width: about the one of its place, in CSS px. */
export function getPreviewUrl(url: string, width: number) {
    return resize(url, Math.min(width * PREVIEW_RATIO, MAX_PREVIEW_WIDTH));
}

/** The image as sharp as the screen, for the place really taken by this one (they are displayed with object-cover). */
export function getSharpUrl(url: string, image: HTMLImageElement) {
    const ratio = image.naturalWidth / image.naturalHeight || 1;
    const width = Math.max(image.offsetWidth, image.offsetHeight * ratio);
    // beyond 2, the difference can't be seen
    return resize(url, width * Math.min(window.devicePixelRatio, 2));
}

/** Whether the large images can be loaded: what the browser knows of the connection (not on Safari and Firefox),
 * then how long the small image, just loaded, has taken. */
export function isGoodConnection(loadedUrl: string) {
    const connection = (navigator as Navigator & {connection?: tConnection}).connection;

    if (connection?.saveData || connection?.effectiveType && connection.effectiveType !== "4g")
        return false;
    const timing = performance.getEntriesByName(loadedUrl).at(-1);
    return !timing || timing.duration < GOOD_DURATION;
}
