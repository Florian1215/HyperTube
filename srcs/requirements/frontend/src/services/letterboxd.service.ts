import apiClient from "@/services/apiClient";
import useApiQuery from "@/hooks/useApiQuery";
import {iMedia} from "@/types/media";
import {tMedia} from "@/types/utils";

export type tLetterboxdStatus = "log" | "watched" | "watchlist";

export interface iLetterboxdNotFound {
    name: string
    year: string
    logs: string[]
    watched: string | null
    watchlist: string | null
}

export type iLetterboxdSuggestion = Pick<iMedia, "type" | "title" | "year" | "backdrop_url"> & {id: string | number};

export interface iLetterboxdAccepted {
    film: iLetterboxdNotFound
    choice: iLetterboxdChoice | null
    ignored: boolean
}

export interface iLetterboxdChoice {
    type: tMedia
    id: number
    status: tLetterboxdStatus
    dates: string[]
}

export interface iLetterboxd {
    username: string | null
    synced_at?: string | null
    status?: "idle" | "importing" | "error"
    done?: number
    total?: number
    not_found?: iLetterboxdNotFound[]
    imported_at?: string | null
    imported?: boolean
    watched_count?: number
    series_count?: number
    watchlist_count?: number
}

export type tLetterboxdDifference = "log" | "watchlist";

export interface iLetterboxdFilm {
    id: number
    title: string
    year: string
    backdrop_url: string
    watched_at?: string | null
}

export interface iLetterboxdDifferences {
    to_log: iLetterboxdFilm[]
    to_watchlist: iLetterboxdFilm[]
}

export const LETTERBOXD_KEY = "letterboxd";
export const LETTERBOXD_DIFFERENCES_KEY = "letterboxd-differences";
export const LETTERBOXD_EXPORT_URL = "https://letterboxd.com/data/export/";
export const LETTERBOXD_FILE_MAX_SIZE_MB = 10;
export const LETTERBOXD_SUGGESTIONS_SIZE = 10;

export function getLetterboxdFilmUrl(movieId: string | number) {
    return `https://letterboxd.com/tmdb/${movieId}/`;
}

export function openLetterboxd(movieId: string | number) {
    window.open(getLetterboxdFilmUrl(movieId), "_blank", "noopener,noreferrer");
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

export function useLetterboxdDifferences(userId: number) {
    return useApiQuery(
        [LETTERBOXD_DIFFERENCES_KEY, userId],
        (locale, signal) => apiClient<iLetterboxdDifferences>("users/letterboxd/differences/", locale, {signal}),
        true,
        0
    );
}

export function removeLetterboxdDifference(locale: string, id: number, type: tLetterboxdDifference) {
    return apiClient<null>("users/letterboxd/differences/", locale, {method: "DELETE", body: JSON.stringify({id, type})});
}

export function getNotFoundKey({name, year}: iLetterboxdNotFound) {
    return `${name} (${year})`;
}

export function getLetterboxdSuggestions(locale: string, films: iLetterboxdNotFound[], signal?: AbortSignal) {
    return apiClient<(iLetterboxdSuggestion[] | null)[]>("users/letterboxd/suggestions/", locale, {
        method: "POST", body: JSON.stringify({films: films.map(({name, year}) => ({name, year}))}), signal
    });
}

export function getNotFoundStatus(film: iLetterboxdNotFound): tLetterboxdStatus {
    if (film.logs.length)
        return "log";
    if (film.watched)
        return "watched";
    if (film.watchlist)
        return "watchlist";
    return "watched";
}

export function chooseLetterboxdMedia(locale: string, {name, year}: iLetterboxdNotFound, choice: iLetterboxdChoice) {
    return apiClient<iLetterboxd>("users/letterboxd/not-found/", locale, {method: "POST", body: JSON.stringify({name, year, ...choice})});
}

export function ignoreLetterboxdFilm(locale: string, {name, year}: iLetterboxdNotFound, ignore = true) {
    return apiClient<iLetterboxd>("users/letterboxd/not-found/", locale, {method: "DELETE", body: JSON.stringify({name, year, ignore})});
}
