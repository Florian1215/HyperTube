import useApiQuery from "@/hooks/useApiQuery";
import apiClient from "@/services/apiClient";
import {tListResponse} from "@/types/api";
import {iAdminDownload, iAdminUser} from "@/types/admin";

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

export function useAdminUsers(page: number, enabled = true) {
    return useApiQuery(
        ["admin-users", page],
        (locale, signal) => apiClient<tListResponse<iAdminUser>>(`admin-panel/users/?page=${page}`, locale, {signal}),
        enabled
    );
}
