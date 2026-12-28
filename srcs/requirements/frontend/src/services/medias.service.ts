import {iMediaDetails, iCollection} from "@/types/media";
import {iMedia, iProgress, iTorrent} from "@/types/media";
import {useDebounce} from "use-debounce";
import useApiQuery, {mapListData, tListData, useApiInfiniteQuery} from "@/hooks/useApiQuery";
import apiClient from "@/services/apiClient";
import {tListResponse} from "@/types/api";
import {Query, QueryClient} from "@tanstack/react-query";
import {tMedia, tSearch} from "@/types/utils";
import {iSerieDetails} from "@/types/serie";
import {iMovieDetails} from "@/types/movie";

export function useMedia(mediaType: tMedia, mediaId: string, enabled = true) {
    return useApiQuery(
        ["media", mediaType, mediaId],
        (locale) => apiClient<iMovieDetails | iSerieDetails>(`${mediaType}/${mediaId}/`, locale),
        enabled,
    );
}

export function useCollection(media?: iMedia) {
    return useApiQuery(
        ["collection", media?.id ?? ""],
        (locale) => apiClient<iCollection>(`movies/${media?.id}/collection/`, locale),
        media?.type === "movies",
    );
}

export const SEARCH_UPCOMING = "upcoming";
export const SEARCH_CONTINUE = "continue to watch";
export const SEARCH_FRIENDS = "friends activity";
export const SEARCH_DIRECTSTREAM = "directstream";

function itemsEndpoint(type: tSearch, search_title: string, page: number) {
    let endpoint = `${type}/`;

    if (search_title === SEARCH_DIRECTSTREAM)
        endpoint += `directstream/?page=${page}`
    else if (search_title === "featured")
        endpoint += `featured/?page=${page}`
    else if (search_title === SEARCH_UPCOMING)
        endpoint += `upcoming/?page=${page}`
    else if (search_title === SEARCH_CONTINUE)
        endpoint += `continue-watching/?page=${page}`
    else if (search_title === SEARCH_FRIENDS)
        endpoint += `friends-activity/?page=${page}`
    else if (search_title === "top-rated")
        endpoint += `top-rated/?page=${page}`
    else if (search_title)
        endpoint += `?search=${encodeURIComponent(search_title)}&page=${page}`;
    else
        endpoint += `?page=${page}`;
    return endpoint;
}

export function useItems(type: tSearch, search_title?: string, page?: number, enabled = true) {
    const [debouncedQuery] = useDebounce(search_title ?? "", 200);

    return useApiQuery(
        ["medias", type, debouncedQuery, page ?? 1],
        (locale, signal) => apiClient<tListResponse<iMedia>>(itemsEndpoint(type, debouncedQuery, page ?? 1), locale, {signal}),
        enabled
    );
}

export function useInfiniteItems(type: tSearch, search_title?: string, enabled = true) {
    const [debouncedQuery] = useDebounce(search_title ?? "", 200);

    return useApiInfiniteQuery(
        ["medias", type, debouncedQuery, "infinite"],
        (locale, page, signal) => apiClient<tListResponse<iMedia>>(itemsEndpoint(type, debouncedQuery, page), locale, {signal}),
        enabled
    );
}

export function updateMediaProgress(mediaId: string, mediaType: tMedia, progress: number, pourcent: number, complete: boolean, addWatchAt=true, season_number?: number, episode_number?: number) {
    let data;
    if (mediaType === "series" && episode_number === undefined) {
        if (season_number !== undefined)
            data = {season_number};
        return apiClient<iProgress>(`series/${mediaId}/watched/`, undefined, {method: "POST", body: JSON.stringify(data)});
    }

    data = {progress, pourcent, complete, ...(!addWatchAt ? { watched_at: null } : {}), season_number, episode_number};
    return apiClient<iProgress>(`${mediaType}/${mediaId}/progress/`, undefined, {method: "PATCH", body: JSON.stringify(data)});
}

/** The API decides whether the video is watched, with the minutes played (utils/watchedMinutes.ts). duration: in seconds */
export function savePlayback(mediaId: string, mediaType: tMedia, progress: number, pourcent: number, watched_minutes: number[], duration: number, season_number?: number, episode_number?: number) {
    const data = {progress, pourcent, watched_minutes, duration: Math.round(duration), season_number, episode_number};
    return apiClient<iProgress>(`${mediaType}/${mediaId}/progress/`, undefined, {method: "PATCH", body: JSON.stringify(data)});
}

/** Without an account there is no history: only the admins see it, on the downloads page. */
export function updateVisitorProgress(streamId: string, pourcent: number) {
    return apiClient<null>(`downloads/${streamId}/progress/`, undefined, {method: "PATCH", body: JSON.stringify({pourcent})});
}

export function logMediaProgress(mediaId: string, mediaType: tMedia, watchedAt: string, rewatch: boolean, season_number?: number, episode_number?: number) {
    const data = {progress: 0, pourcent: 100, complete: true, watched_at: watchedAt, rewatch, season_number, episode_number};
    return apiClient<iProgress>(`${mediaType}/${mediaId}/progress/`, undefined, {method: "PATCH", body: JSON.stringify(data)});
}

export function deleteMediaProgress(mediaId: string, mediaType: tMedia, season_number?: number, episode_number?: number) {
    let data;
    if (mediaType === "series" && episode_number === undefined) {
        if (season_number !== undefined)
            data = {season_number};
        return apiClient<iProgress>(`series/${mediaId}/watched/`, undefined, {method: "DELETE", body: JSON.stringify(data)});
    }
    if (mediaType === "series")
        data = {episode_number, season_number};
    return apiClient<iProgress>(`${mediaType}/${mediaId}/progress/`, undefined, {method: "DELETE", body: JSON.stringify(data)});
}

export function updateMediaFeature(local: string, mediaType: tMedia, mediaId: string, feature: boolean, backdrop_url: string) {
    return apiClient<iMedia>(`${mediaType}/${mediaId}/feature/`, local, {method: "PATCH", body: JSON.stringify({feature, backdrop_url})});
}

export function updateMediaWatchlist(mediaId: string, mediaType: tMedia, inWatchlist: boolean) {
    return apiClient<{in_watchlist: boolean}>(`${mediaType}/${mediaId}/watchlist/`, undefined, {method: inWatchlist ? "POST" : "DELETE"});
}

export function updateMediaLike(mediaId: string, mediaType: tMedia, liked: boolean) {
    return apiClient<{liked: boolean}>(`${mediaType}/${mediaId}/like/`, undefined, {method: liked ? "POST" : "DELETE"});
}

export async function hideRequestedMedia(queryClient: QueryClient, userId: number, media: Pick<iMedia, "id" | "type">) {
    await apiClient<null>(`${media.type}/${media.id}/continue-watching/`, undefined, {method: "DELETE"});
    void queryClient.invalidateQueries({queryKey: ["user-media-history", userId, "continue"]});
    void queryClient.invalidateQueries({queryKey: ["medias", media.type, SEARCH_CONTINUE]});
    void queryClient.invalidateQueries({queryKey: ["torrent-request", media.type]});
}

/** A paused series is hidden from "Continue watching" and "Coming soon". The API resumes it when an episode is watched. */
export async function updateSeriePause(queryClient: QueryClient, media: Pick<iMedia, "id">, paused: boolean) {
    await apiClient<Pick<iMedia, "watch_state">>(`series/${media.id}/pause/`, undefined, {method: paused ? "POST" : "DELETE"});
    // every list tells whether its series are paused
    ["medias", "user-media-history", "user-watchlist", "user-library", "person"].forEach((key) => void queryClient.invalidateQueries({queryKey: [key]}));
    void queryClient.invalidateQueries({queryKey: ["media", "series", String(media.id)]});
}

/** The new state of a media in every list where it's displayed. */
function syncMediaState(queryClient: QueryClient, media: Pick<iMedia, "id" | "type">, state: Pick<iMedia, "in_watchlist" | "liked">) {
    const mediaId = String(media.id);
    const setState = <T extends Pick<iMedia, "id" | "type">>(item: T): T =>
        (String(item.id) === mediaId && item.type === media.type) ? {...item, ...state} : item;

    [{queryKey: ["medias", media.type]}, {queryKey: ["user-media-history"]}, {queryKey: ["user-watchlist"]}, {queryKey: ["person"], predicate: (query: Query) => query.queryKey[2] === "medias"}].forEach((filters) => {
        queryClient.setQueriesData<tListData<iMedia>>(filters, (current) => current && mapListData(current, (list) => list.results ? {...list, results: list.results.map(setState)} : list));
    });
    queryClient.setQueriesData<iCollection>({queryKey: ["collection"]}, (current) => current?.parts && {...current, parts: current.parts.map(setState)});
    queryClient.setQueriesData<iMediaDetails>({queryKey: ["media", media.type, mediaId]}, (current) => current && {...current, ...state});
    void queryClient.invalidateQueries({queryKey: ["user-library"]});
}

export function syncMediaWatchlist(queryClient: QueryClient, media: Pick<iMedia, "id" | "type">, inWatchlist: boolean) {
    syncMediaState(queryClient, media, {in_watchlist: inWatchlist});
    void queryClient.invalidateQueries({queryKey: ["user-watchlist"]});
}

export function syncMediaLike(queryClient: QueryClient, media: Pick<iMedia, "id" | "type">, liked: boolean) {
    syncMediaState(queryClient, media, {liked});
    // filtered by the likes
    void queryClient.invalidateQueries({queryKey: ["user-library"]});
    refreshWatchedBy(queryClient, media);
}

/** The heart and the bubble on the pictures of "Watched by". Without a media, the ones of every media. */
export function refreshWatchedBy(queryClient: QueryClient, media?: Pick<iMedia, "id" | "type">) {
    void queryClient.invalidateQueries({queryKey: media ? ["media", media.type, String(media.id)] : ["media"]});
    if (media?.type !== "movies")
        void queryClient.invalidateQueries({queryKey: media ? ["series", String(media.id), "season"] : ["series"]});
}

const NO_PROGRESS: iProgress = {progress: 0, complete: false, pourcent: 0, watched_at: ""};

export function syncMediaProgress(queryClient: QueryClient, userId: number, media: iMedia, progress?: iProgress, episodeNumber?: number) {
    const mediaId = String(media.id);
    const sameMedia = (item: iMedia) => String(item.id) === mediaId && item.type === media.type;

    void queryClient.invalidateQueries({queryKey: ["user-media-history", userId, "continue"]});
    void queryClient.invalidateQueries({queryKey: ["user-media-history", "following"]});
    void queryClient.invalidateQueries({queryKey: ["user-library", userId]});
    void queryClient.invalidateQueries({queryKey: ["medias", media.type, SEARCH_FRIENDS]});

    void queryClient.invalidateQueries({queryKey: ["people"]});

    if (progress?.complete && episodeNumber === undefined)
        syncMediaWatchlist(queryClient, media, false);
    else if (progress?.complete)
        void queryClient.invalidateQueries({queryKey: ["user-watchlist"]});
    void queryClient.invalidateQueries({queryKey: ["person"], predicate: (query) => query.queryKey[2] !== "medias" || episodeNumber !== undefined});

    if (media.type === "series") {
        // started or resumed: its next episodes are back in "Coming soon"
        if (media.watch_state !== "watching")
            void queryClient.invalidateQueries({queryKey: ["user-watchlist"]});
        void queryClient.invalidateQueries({queryKey: ["series", mediaId, "season"]});
        void queryClient.invalidateQueries({queryKey: ["user-media-history", userId]});
        void queryClient.invalidateQueries({queryKey: ["media", media.type, mediaId]});
        if (episodeNumber !== undefined) {
            void queryClient.invalidateQueries({queryKey: ["medias", media.type]});
            return;
        }
    }

    const newProgress = {...(progress ?? NO_PROGRESS), ...(progress?.complete && {seen: true})};
    queryClient.setQueriesData<tListData<iMedia>>({queryKey: ["medias", media.type]}, (current) => current && mapListData(current, (list) => ({
        ...list,
        results: list.results.map((item) => sameMedia(item) ? {...item, ...newProgress} : item),
    })));
    queryClient.setQueriesData<tListResponse<iMedia>>({queryKey: ["person"], predicate: (query) => query.queryKey[2] === "medias"}, (current) => current && {
        ...current,
        results: current.results.map((item) => sameMedia(item) ? {...item, ...newProgress} : item),
    });
    queryClient.setQueriesData<iMediaDetails>({queryKey: ["media", media.type, mediaId]}, (current) => current && {...current, ...newProgress});
    if (!progress || newProgress.complete !== media.complete)
        void queryClient.invalidateQueries({queryKey: ["media", media.type, mediaId]});
    if (!progress) {
        // only the last view is deleted: the media may still be watched thanks to a previous one
        void queryClient.invalidateQueries({queryKey: ["medias", media.type]});
        void queryClient.invalidateQueries({queryKey: ["person"], predicate: (query) => query.queryKey[2] === "medias"});
    }
    if (media.type === "series")
        return;

    const updatedMedia = {...media, ...newProgress};
    const historyQueries = queryClient.getQueriesData<tListResponse<iMedia>>({queryKey: ["user-media-history", userId]});
    historyQueries.forEach(([queryKey, current]) => {
        if (!current || (queryKey[2] && queryKey[2] !== media.type))
            return;
        const findProgress = current.results.some(sameMedia);
        let nextCount = current.count;
        let nextHistory: iMedia[];

        if (!progress) {
            if (!findProgress)
                return;
            const index = current.results.findIndex(sameMedia);
            nextHistory = current.results.filter((_, i) => i !== index);
            nextCount -= 1;
        }
        else if (findProgress)
            nextHistory = current.results.map((item) => sameMedia(item) ? {...item, ...newProgress} : item);
        else {
            nextCount += 1;
            nextHistory = [updatedMedia, ...current.results];
        }

        queryClient.setQueryData(queryKey, {
            ...current,
            results: nextHistory,
            count: nextCount,
        });
    });
}

/** ready: the video can be played, even if the rest of it is still being downloaded. progress: % of the video downloaded.
 * error: why the download failed, when its status is "error". The API ends by itself the downloads that don't advance anymore. */
export type tTorrentStream = {id: string, status: iTorrent["status"], stream: string, ready: boolean, progress: number, error: string | null, error_code: "transcode_unreachable" | null};

export function torrentStreaming(torrentId: string, episode_number?: number, season_number?: number) {
    return apiClient<tTorrentStream>(`torrents/${torrentId}/`, undefined, {method: "POST", body: JSON.stringify({episode_number, season_number})});
}

export function torrentStreamStatus(torrentId: string, episode_number?: number, season_number?: number) {
    const params = new URLSearchParams();
    if (episode_number !== undefined)
        params.set("episode_number", String(episode_number));
    if (season_number !== undefined)
        params.set("season_number", String(season_number));
    return apiClient<tTorrentStream>(`torrents/${torrentId}/${params.size ? `?${params}` : ""}`);
}

/** excludedIds: the torrents that failed to start, not selected by the API while another one is left. */
export function useTorrents(media?: iMedia, season_number?: number, episode_number?: number, excludedIds: string[] = []) {
    const isSerie = media?.type === "series";
    const exclude = excludedIds.join(",");

    return useApiQuery(
        ["torrents", media?.type ?? "", media?.id ?? "", isSerie ? season_number : undefined, isSerie ? episode_number : undefined, exclude],
        (locale) => {
            const params = new URLSearchParams();

            if (isSerie) {
                params.set("season_number", String(season_number));
                if (episode_number !== undefined)
                    params.set("episode_number", String(episode_number));
            }
            if (exclude)
                params.set("exclude", exclude);
            return apiClient<tListResponse<iTorrent>>(`${media?.type}/${media?.id}/torrents/${params.size ? `?${params}` : ""}`, locale);
        },
        media !== undefined && (!isSerie || season_number !== undefined)
    );
}

/** selected_id: the torrent selected by the API after the change. */
type tDefaultTorrent = {torrent_id: string | null, selected_id: string | null};

export function updateDefaultTorrent(media: Pick<iMedia, "id" | "type">, torrentId: string | null, season_number?: number, episode_number?: number) {
    let endpoint = `${media.type}/${media.id}/torrents/default/`;

    if (media.type === "series")
        endpoint += `?season_number=${season_number}&episode_number=${episode_number}`;
    if (torrentId === null)
        return apiClient<tDefaultTorrent>(endpoint, undefined, {method: "DELETE"});
    return apiClient<tDefaultTorrent>(endpoint, undefined, {method: "PUT", body: JSON.stringify({torrent_id: torrentId})});
}

type tTorrentRequest = {requested: boolean};

/** A series is requested by season, never by episode. */
function torrentRequestEndpoint(media: Pick<iMedia, "id" | "type">, season_number?: number) {
    const endpoint = `${media.type}/${media.id}/torrents/request/`;

    if (media.type === "series")
        return `${endpoint}?season_number=${season_number}`;
    return endpoint;
}

export function useTorrentRequest(media?: iMedia, season_number?: number, enabled = true) {
    const isSerie = media?.type === "series";

    return useApiQuery(
        ["torrent-request", media?.type ?? "", media?.id ?? "", isSerie ? season_number : undefined],
        () => apiClient<tTorrentRequest>(torrentRequestEndpoint(media!, season_number)),
        enabled && media !== undefined
    );
}

export function updateTorrentRequest(media: Pick<iMedia, "id" | "type">, requested: boolean, season_number?: number) {
    return apiClient<tTorrentRequest>(torrentRequestEndpoint(media, season_number), undefined, {method: requested ? "POST" : "DELETE"});
}
