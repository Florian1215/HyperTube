const MAX_THRESHOLD = 5 * 60;
const THRESHOLD_SHARE = 0.2;
const MOVIE_CREDITS = 15 * 60;
const EPISODE_CREDITS = 3 * 60;
const CREDITS_SHARE = 0.15;

export function getPlaybackThreshold(duration: number) {
    return Math.min(MAX_THRESHOLD, duration * THRESHOLD_SHARE);
}

export function getCreditsDuration(duration: number, isEpisode: boolean) {
    return Math.min(isEpisode ? EPISODE_CREDITS : MOVIE_CREDITS, duration * CREDITS_SHARE);
}
