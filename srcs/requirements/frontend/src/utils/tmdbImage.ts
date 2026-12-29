const TMDB_IMAGE = /(image\.tmdb\.org\/t\/p\/)\w+\//;
const WIDTHS = [185, 300, 500, 780, 1280];
const MAX_PREVIEW_WIDTH = 780;
const PREVIEW_RATIO = 0.75;
const TOLERANCE = 0.85;
const GOOD_DURATION = 1000;

type tConnection = {effectiveType?: string, saveData?: boolean};

export function isTmdbImage(url: string) {
    return TMDB_IMAGE.test(url);
}

function resize(url: string, width: number) {
    const size = WIDTHS.find((w) => w >= width * TOLERANCE);
    return url.replace(TMDB_IMAGE, `$1${size ? `w${size}` : "original"}/`);
}

export function getUrlWidth(url: string) {
    const size = url.match(/\/t\/p\/w(\d+)\//);
    return size ? Number(size[1]) : Infinity;
}

export function getPreviewUrl(url: string, width: number) {
    return resize(url, Math.min(width * PREVIEW_RATIO, MAX_PREVIEW_WIDTH));
}

export function getSharpUrl(url: string, image: HTMLImageElement) {
    const ratio = image.naturalWidth / image.naturalHeight || 1;
    const width = Math.max(image.offsetWidth, image.offsetHeight * ratio);
    return resize(url, width * Math.min(window.devicePixelRatio, 2));
}

export function isGoodConnection(loadedUrl: string) {
    const connection = (navigator as Navigator & {connection?: tConnection}).connection;

    if (connection?.saveData || connection?.effectiveType && connection.effectiveType !== "4g")
        return false;
    const timing = performance.getEntriesByName(loadedUrl).at(-1);
    return !timing || timing.duration < GOOD_DURATION;
}
