import useApiQuery from "@/hooks/useApiQuery";
import apiClient from "@/services/apiClient";
import {tListResponse} from "@/types/api";
import {iAdminDownload, iAdminRequest, iAdminUser} from "@/types/admin";

export function useAdminDownloads(page: number, enabled = true) {
    return useApiQuery(
        ["admin-downloads", page],
        (locale, signal) => apiClient<tListResponse<iAdminDownload>>(`admin-panel/downloads/?page=${page}`, locale, {signal}),
        enabled
    );
}

/** Deletes the download and its files; an error is returned when the files cannot be removed (the download is kept). */
export function deleteAdminDownload(locale: string, downloadId: string) {
    // the ids of the episodes of a season pack contain slashes, kept as path segments
    const path = downloadId.split("/").map(encodeURIComponent).join("/");
    return apiClient<void>(`admin-panel/downloads/${path}/`, locale, {method: "DELETE"});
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

/** Starts the download and makes the media available to the users who asked for it. */
export function uploadRequestTorrent(locale: string, requestId: number, file: File) {
    const body = new FormData();

    body.append("file", file);
    return apiClient<{torrent_id: string, is_season_pack: boolean}>(`admin-panel/requests/${requestId}/import/`, locale, {method: "POST", body});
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
