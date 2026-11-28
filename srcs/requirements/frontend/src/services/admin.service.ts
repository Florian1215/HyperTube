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

export function useAdminUsers(page: number, enabled = true) {
    return useApiQuery(
        ["admin-users", page],
        (locale, signal) => apiClient<tListResponse<iAdminUser>>(`admin-panel/users/?page=${page}`, locale, {signal}),
        enabled
    );
}
