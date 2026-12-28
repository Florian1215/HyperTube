import useApiQuery from "@/hooks/useApiQuery";
import apiClient, {getApiFileUrl} from "@/services/apiClient";
import {tListResponse} from "@/types/api";
import {iAdminDownload, iAdminRequest, iAdminSubtitle, iAdminUser, iAdminView} from "@/types/admin";

/** The downloads, and who watched a video, the last ones first. */
export function useAdminDownloads(page: number, enabled = true) {
    return useApiQuery(
        ["admin-downloads", page],
        (locale, signal) => apiClient<tListResponse<iAdminDownload | iAdminView>>(`admin-panel/downloads/?page=${page}`, locale, {signal}),
        enabled
    );
}

/** The downloads of the .torrent files given to the requests, `followed` until they are ready. */
export function useAdminImports(page: number, enabled = true, followed = true) {
    return useApiQuery(
        ["admin-downloads", "imported", page],
        (locale, signal) => apiClient<tListResponse<iAdminDownload>>(`admin-panel/downloads/?imported=1&page=${page}`, locale, {signal}),
        enabled,
        undefined,
        (imports) => followed && imports?.results.some(({status}) => status === "downloading" || status === "transcoding") ? 5000 : false
    );
}

/** The ids of the episodes of a season pack contain slashes, kept as path segments. */
function downloadPath(downloadId: string) {
    return downloadId.split("/").map(encodeURIComponent).join("/");
}

/** Asked before it is needed: a tab opened after a request would be blocked by the browser. */
export function useAdminImdbId(downloadId: string, enabled: boolean) {
    return useApiQuery(
        ["admin-imdb", downloadId],
        (locale, signal) => apiClient<{imdb_id: string | null}>(`admin-panel/downloads/${downloadPath(downloadId)}/imdb/`, locale, {signal}),
        enabled,
        Infinity
    );
}

export function getStreamUrl(downloadId: string, file: string) {
    return getApiFileUrl(`stream/${downloadPath(downloadId)}/${file}`);
}

/** The subtitles of the video are only known once it is `playable`. */
export function useAdminSubtitles(downloadId: string, playable: boolean) {
    return useApiQuery(
        ["admin-subtitles", downloadId, playable],
        (locale, signal) => apiClient<iAdminSubtitle[]>(`admin-panel/downloads/${downloadPath(downloadId)}/subtitles/`, locale, {signal})
    );
}

/** Adds a .srt or .vtt file; like the two next ones, returns every subtitle of the download. */
export function uploadSubtitle(locale: string, downloadId: string, file: File, language: string) {
    const body = new FormData();

    body.append("file", file);
    body.append("language", language);
    return apiClient<iAdminSubtitle[]>(`admin-panel/downloads/${downloadPath(downloadId)}/subtitles/`, locale, {method: "POST", body});
}

/** Synchronizes a subtitle for everyone. */
export function updateSubtitleOffset(locale: string, downloadId: string, file: string, offset: number) {
    return apiClient<iAdminSubtitle[]>(`admin-panel/downloads/${downloadPath(downloadId)}/subtitles/${file}/`, locale, {method: "PATCH", body: JSON.stringify({offset})});
}

export function deleteSubtitle(locale: string, downloadId: string, file: string) {
    return apiClient<iAdminSubtitle[]>(`admin-panel/downloads/${downloadPath(downloadId)}/subtitles/${file}/`, locale, {method: "DELETE"});
}

/** Deletes the download and its files; an error is returned when the files cannot be removed (the download is kept). */
export function deleteAdminDownload(locale: string, downloadId: string) {
    return apiClient<void>(`admin-panel/downloads/${downloadPath(downloadId)}/`, locale, {method: "DELETE"});
}

/** The released movies and episodes the users asked for, without any torrent found automatically. */
export function useAdminRequests(page: number, enabled = true) {
    return useApiQuery(
        ["admin-requests", page],
        (locale, signal) => apiClient<tListResponse<iAdminRequest>>(`admin-panel/requests/?page=${page}`, locale, {signal}),
        enabled,
        // the other users add some meanwhile: asked again when the tab or the page is opened
        60 * 1000
    );
}

/** Starts the download, that is returned, and makes the media available to the users who asked for it. */
export function uploadRequestTorrent(locale: string, requestId: number, file: File) {
    const body = new FormData();

    body.append("file", file);
    return apiClient<iAdminDownload>(`admin-panel/requests/${requestId}/import/`, locale, {method: "POST", body});
}

/** Gives the request of an admin to another user. */
export function updateRequestUser(locale: string, requestId: number, userId: number, newUserId: number) {
    return apiClient<void>(`admin-panel/requests/${requestId}/user/`, locale, {method: "PATCH", body: JSON.stringify({user: userId, new_user: newUserId})});
}

/** The last active users first, only the ones whose username contains the search if there's one. */
export function useAdminUsers(page: number, enabled = true, search = "") {
    return useApiQuery(
        ["admin-users", page, search],
        (locale, signal) => apiClient<tListResponse<iAdminUser>>(`admin-panel/users/?page=${page}` + (search ? `&search=${encodeURIComponent(search)}` : ""), locale, {signal}),
        enabled
    );
}
