import apiClient from "@/services/apiClient";
import useApiQuery from "@/hooks/useApiQuery";

export interface iLetterboxd {
    username: string | null
    synced_at?: string | null
    status?: "idle" | "importing" | "error"
    done?: number
    total?: number
    not_found?: string[]
    imported_at?: string | null
}

export const LETTERBOXD_KEY = "letterboxd";
export const LETTERBOXD_EXPORT_URL = "https://letterboxd.com/settings/data/";
export const LETTERBOXD_FILE_MAX_SIZE_MB = 10;

/** Letterboxd redirects the TMDB id to the page of the film. */
export function openLetterboxd(movieId: string | number) {
    window.open(`https://letterboxd.com/tmdb/${movieId}/`, "_blank", "noopener,noreferrer");
}

export function getLetterboxdProfileUrl(username: string) {
    return `https://letterboxd.com/${username}/`;
}

export function useLetterboxd(userId?: number) {
    return useApiQuery(
        [LETTERBOXD_KEY, userId],
        (locale, signal) => apiClient<iLetterboxd>("users/letterboxd/", locale, {signal}),
        !!userId
    );
}

export function connectLetterboxd(locale: string, username: string) {
    return apiClient<iLetterboxd>("users/letterboxd/", locale, {method: "PUT", body: JSON.stringify({username})});
}

export function disconnectLetterboxd(locale: string) {
    return apiClient<iLetterboxd>("users/letterboxd/", locale, {method: "DELETE"});
}

export function importLetterboxd(locale: string, files: File[]) {
    const data = new FormData();

    files.forEach((file) => data.append("file", file));
    return apiClient<iLetterboxd>("users/letterboxd/import/", locale, {method: "POST", body: data});
}
