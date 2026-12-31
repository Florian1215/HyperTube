import {QueryClient} from "@tanstack/react-query";
import useApiQuery from "@/hooks/useApiQuery";
import apiClient, {getApiFileUrl} from "@/services/apiClient";
import {tListResponse} from "@/types/api";
import {iAdminDownload, iAdminRequest, iAdminSubtitle, iAdminUser, iAdminViewedDownload, iDownloadList} from "@/types/admin";

const DOWNLOADS_REFRESH_DELAY = 15000;

export function useAdminDownloads(page: number, {sort, order, type}: iDownloadList, enabled = true) {
    const params = new URLSearchParams({page: String(page), sort, order, ...(type && {type})});

    return useApiQuery(
        ["admin-downloads", page, sort, order, type],
        (locale, signal) => apiClient<tListResponse<iAdminViewedDownload>>(`admin-panel/downloads/?${params}`, locale, {signal}),
        enabled,
        undefined,
        () => DOWNLOADS_REFRESH_DELAY
    );
}

export function useAdminImports(page: number, enabled = true, followed = true) {
    return useApiQuery(
        ["admin-downloads", "imported", page],
        (locale, signal) => apiClient<tListResponse<iAdminDownload>>(`admin-panel/downloads/?imported=1&page=${page}`, locale, {signal}),
        enabled,
        undefined,
        (imports) => followed && imports?.results.some(({status}) => status === "downloading" || status === "transcoding") ? 5000 : false
    );
}

function downloadPath(downloadId: string) {
    return downloadId.split("/").map(encodeURIComponent).join("/");
}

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

export function useAdminSubtitles(downloadId: string, playable: boolean) {
    return useApiQuery(
        ["admin-subtitles", downloadId, playable],
        (locale, signal) => apiClient<iAdminSubtitle[]>(`admin-panel/downloads/${downloadPath(downloadId)}/subtitles/`, locale, {signal})
    );
}

export function uploadSubtitle(locale: string, downloadId: string, file: File, language: string) {
    const body = new FormData();

    body.append("file", file);
    body.append("language", language);
    return apiClient<iAdminSubtitle[]>(`admin-panel/downloads/${downloadPath(downloadId)}/subtitles/`, locale, {method: "POST", body});
}

export function updateSubtitleOffset(locale: string, downloadId: string, file: string, offset: number) {
    return apiClient<iAdminSubtitle[]>(`admin-panel/downloads/${downloadPath(downloadId)}/subtitles/${file}/`, locale, {method: "PATCH", body: JSON.stringify({offset})});
}

export function deleteSubtitle(locale: string, downloadId: string, file: string) {
    return apiClient<iAdminSubtitle[]>(`admin-panel/downloads/${downloadPath(downloadId)}/subtitles/${file}/`, locale, {method: "DELETE"});
}

export function deleteAdminDownload(locale: string, downloadId: string) {
    return apiClient<void>(`admin-panel/downloads/${downloadPath(downloadId)}/`, locale, {method: "DELETE"});
}

export function markViewAsWatched(locale: string, viewId: number) {
    return apiClient<void>(`admin-panel/views/${viewId}/watched/`, locale, {method: "POST"});
}

export function clearView(locale: string, viewId: number) {
    return apiClient<void>(`admin-panel/views/${viewId}/`, locale, {method: "DELETE"});
}

export async function refreshAfterViewChange(queryClient: QueryClient) {
    ["admin-users", "media", "medias", "series", "people", "person", "user-media-history", "user-watchlist", "user-library"].forEach((key) => void queryClient.invalidateQueries({queryKey: [key]}));
    await queryClient.invalidateQueries({queryKey: ["admin-downloads"]});
}

export function useAdminRequests(page: number, enabled = true) {
    return useApiQuery(
        ["admin-requests", page],
        (locale, signal) => apiClient<tListResponse<iAdminRequest>>(`admin-panel/requests/?page=${page}`, locale, {signal}),
        enabled,
        60 * 1000
    );
}

export function deleteAdminRequest(locale: string, requestId: number) {
    return apiClient<void>(`admin-panel/requests/${requestId}/`, locale, {method: "DELETE"});
}

export function uploadRequestTorrent(locale: string, requestId: number, file: File) {
    const body = new FormData();

    body.append("file", file);
    return apiClient<iAdminDownload>(`admin-panel/requests/${requestId}/import/`, locale, {method: "POST", body});
}

export function updateRequestUser(locale: string, requestId: number, userId: number, newUserId: number) {
    return apiClient<void>(`admin-panel/requests/${requestId}/user/`, locale, {method: "PATCH", body: JSON.stringify({user: userId, new_user: newUserId})});
}

export function useAdminUsers(page: number, enabled = true, search = "") {
    return useApiQuery(
        ["admin-users", page, search],
        (locale, signal) => apiClient<tListResponse<iAdminUser>>(`admin-panel/users/?page=${page}` + (search ? `&search=${encodeURIComponent(search)}` : ""), locale, {signal}),
        enabled
    );
}
