import apiClient from "@/services/apiClient";
import {useDebounce} from "use-debounce";
import useApiQuery from "@/hooks/useApiQuery";
import {tListResponse} from "@/types/api";
import {iMedia} from "@/types/media";
import {MEDIA_TYPES, tMedia} from "@/types/utils";

export type tLetterboxdStatus = "log" | "watched" | "watchlist";

/** A film of the export that was not found: the dates of its logs, and the ones it was marked as watched and added to the watchlist. */
export interface iLetterboxdNotFound {
    name: string
    year: string
    logs: string[]
    watched: string | null
    watchlist: string | null
}

/** What the user chose for a film not found */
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
    /** The whole account was imported, not just some of its files */
    imported?: boolean
    watched_count?: number
    series_count?: number
    watchlist_count?: number
}

export interface iLetterboxdFilm {
    id: number
    title: string
    year: string
}

/** The movies of HyperTube missing on Letterboxd. */
export interface iLetterboxdDifferences {
    to_log: iLetterboxdFilm[]
    to_watchlist: iLetterboxdFilm[]
}

export type tLetterboxdDifference = "log" | "watchlist";

export const LETTERBOXD_KEY = "letterboxd";
export const LETTERBOXD_DIFFERENCES_KEY = "letterboxd-differences";
/** Downloads the .zip directly, after the sign in page when needed. */
export const LETTERBOXD_EXPORT_URL = "https://letterboxd.com/data/export/";
export const LETTERBOXD_FILE_MAX_SIZE_MB = 10;

/** Letterboxd redirects the TMDB id to the page of the film. */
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
        // always outdated: read again when the user comes back from Letterboxd
        0
    );
}

export function setLetterboxdDifferenceDone(locale: string, movieId: number, type: tLetterboxdDifference) {
    return apiClient<iLetterboxdDifferences>("users/letterboxd/differences/", locale, {method: "POST", body: JSON.stringify({id: movieId, type})});
}

export function getNotFoundStatus(film: iLetterboxdNotFound): tLetterboxdStatus {
    if (film.logs.length)
        return "log";
    return film.watchlist && !film.watched ? "watchlist" : "watched";
}

export function chooseLetterboxdMedia(locale: string, {name, year}: iLetterboxdNotFound, choice: iLetterboxdChoice) {
    return apiClient<iLetterboxd>("users/letterboxd/not-found/", locale, {method: "POST", body: JSON.stringify({name, year, ...choice})});
}

export function ignoreLetterboxdFilm(locale: string, {name, year}: iLetterboxdNotFound) {
    return apiClient<iLetterboxd>("users/letterboxd/not-found/", locale, {method: "DELETE", body: JSON.stringify({name, year})});
}

/** The movies and the series with this title, by turns: the best results of both are first. */
export function useLetterboxdSearch(query: string) {
    const [search] = useDebounce(query.trim(), 300);
    const {data, isLoading} = useApiQuery(
        ["letterboxd-search", search],
        async (locale, signal) => {
            const lists = await Promise.all(MEDIA_TYPES.map((type) => apiClient<tListResponse<iMedia>>(`${type}/?search=${encodeURIComponent(search)}&page=1`, locale, {signal})));
            const count = Math.max(...lists.map((list) => list.results.length));
            return Array.from({length: count}, (_, i) => lists.flatMap((list) => list.results[i] ?? [])).flat();
        },
        !!search
    );
    return {results: search ? data ?? [] : [], isLoading};
}
