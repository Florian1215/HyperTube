import {iTorrent} from "@/types/media";

/** GB of one video */
const MOVIE_SIZE = {min: 1.5, ideal: 2.5, max: 3.5};
const EPISODE_SIZE = {min: 0.3, ideal: 1, max: 1.5};
/** GB of one video: a bigger torrent is only chosen when nothing else is left */
const MAX_VIDEO_SIZE = 20;
/** the size counts more than the quality, the language and the seeders */
const SIZE_WEIGHT = 150;

const statusScore: Record<string, number> = {
    "completed": 3000,
    "transcoding": 2000,
    "downloading": 1000,
    // its last download failed: only chosen when nothing else is left
    "error": -1000,
};

const qualityScore: Record<string, number> = {
    "2160p": 100,
    "1080p": 70,
    "720p": 40,
    "480p": 20,
};

const languageScore: Record<string, number> = {
    "MULTI": 30,
    "TRUEFRENCH": 25,
    "FRENCH": 20,
    "VOSTFR": 10,
    "VO": 0,
};

/** The size of the one video streamed from the torrent, null when it can't be known. */
function getVideoSize(torrent: iTorrent, isSerie: boolean, episodeCount?: number) {
    if (!isSerie || !torrent.is_season_pack)
        return torrent.size;
    // the whole series: its size says nothing about one episode
    if (torrent.is_complete_pack || !episodeCount)
        return null;
    return torrent.size / episodeCount;
}

/** SIZE_WEIGHT at the ideal size, down to 0 at MAX_VIDEO_SIZE (or as far below the ideal), on a log scale:
 * a 4 GB movie stays close to the ideal, an 18 GB one is far from it. */
function getSizeScore(videoSize: number, ideal: number) {
    if (videoSize <= 0)
        return 0;
    const distance = Math.abs(Math.log(videoSize / ideal)) / Math.log(MAX_VIDEO_SIZE / ideal);
    return SIZE_WEIGHT * (1 - Math.min(1, distance));
}

interface iBestTorrentOptions {
    /** false: the automatic selection, without the torrent chosen by an admin */
    useDefault?: boolean
    /** the torrents that failed to start: skipped while another one is left */
    excludedIds?: string[]
}

export default function getBestTorrent(allTorrents?: iTorrent[], isSerie = false, episodeCount?: number, {useDefault = true, excludedIds = []}: iBestTorrentOptions = {}) {
    if (!allTorrents || !allTorrents.length)
        return null;

    const remaining = allTorrents.filter((torrent) => !excludedIds.includes(torrent.id));
    const torrents = remaining.length ? remaining : allTorrents;

    // the torrent chosen by an admin replaces the automatic selection
    const defaultTorrent = useDefault ? torrents.find((torrent) => torrent.is_default) : undefined;
    if (defaultTorrent)
        return defaultTorrent;

    const expected = isSerie ? EPISODE_SIZE : MOVIE_SIZE;
    const scored = torrents.map((torrent) => {
        const videoSize = getVideoSize(torrent, isSerie, episodeCount);
        const status = statusScore[torrent.status] || 0;
        const score = status +
            (videoSize !== null ? getSizeScore(videoSize, expected.ideal) : 0) +
            (qualityScore[torrent.quality] || 0) +
            (languageScore[torrent.language] || 0) +
            Math.log10(torrent.seeders + 1) * 30;
        return {torrent, videoSize, status, score};
    });

    // never above MAX_VIDEO_SIZE, even already downloaded, while a smaller one exists
    const notTooBig = scored.filter(({videoSize}) => videoSize === null || videoSize <= MAX_VIDEO_SIZE);
    if (!notTooBig.length)
        return scored.reduce((smallest, item) => item.torrent.size < smallest.torrent.size ? item : smallest).torrent;
    const candidates = notTooBig;
    // the expected size first: the others only when none has it (or when already downloaded)
    const inRange = candidates.filter(({videoSize, status}) =>
        status > 0 || videoSize === null || (videoSize >= expected.min && videoSize <= expected.max));
    const ranked = inRange.length ? inRange : candidates;

    ranked.sort((a, b) => b.score - a.score);
    return ranked[0].torrent;
}
