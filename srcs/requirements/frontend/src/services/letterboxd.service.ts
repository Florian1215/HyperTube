import apiClient from "@/services/apiClient";
import useApiQuery from "@/hooks/useApiQuery";
import {iMedia} from "@/types/media";
import {tMedia} from "@/types/utils";

export type tLetterboxdStatus = "log" | "watched" | "watchlist";

/** A film of the export that was not found: the dates of its logs, and the ones it was marked as watched and added to the watchlist. */
export interface iLetterboxdNotFound {
    name: string
    year: string
    logs: string[]
    watched: string | null
    watchlist: string | null
    liked?: boolean
    reviewed?: boolean
    rated?: boolean
}

/** A media that can be a film not found */
export type iLetterboxdSuggestion = Pick<iMedia, "type" | "title" | "year" | "backdrop_url"> & {id: string | number};

/** A film not found when all are accepted: imported with this choice, or removed from the list without one */
export interface iLetterboxdAccepted {
    film: iLetterboxdNotFound
    choice: iLetterboxdChoice | null
    /** the user doesn't want it: the next imports don't search it again */
    ignored: boolean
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
    /** It was, but before the likes and the reviews were read: the export has to be sent again */
    opinions_missing?: boolean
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
    /** only for the movies to log, null when it was watched without a date */
    watched_at?: string | null
}

/** The movies of HyperTube missing on Letterboxd. */
export interface iLetterboxdDifferences {
    to_log: iLetterboxdFilm[]
    to_watchlist: iLetterboxdFilm[]
}

export const LETTERBOXD_KEY = "letterboxd";
export const LETTERBOXD_DIFFERENCES_KEY = "letterboxd-differences";
/** Downloads the .zip directly, after the sign in page when needed. */
export const LETTERBOXD_EXPORT_URL = "https://letterboxd.com/data/export/";
export const LETTERBOXD_FILE_MAX_SIZE_MB = 10;
/** The maximum of films for each request of suggestions */
export const LETTERBOXD_SUGGESTIONS_SIZE = 10;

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

/** Removes a film from HyperTube: its views missing on Letterboxd, or its place in the watchlist. */
export function removeLetterboxdDifference(locale: string, id: number, type: tLetterboxdDifference) {
    return apiClient<null>("users/letterboxd/differences/", locale, {method: "DELETE", body: JSON.stringify({id, type})});
}

export function getNotFoundKey({name, year}: iLetterboxdNotFound) {
    return `${name} (${year})`;
}

/** The medias that can be each film, in the same order, the closest first. null when the search failed. */
export function getLetterboxdSuggestions(locale: string, films: iLetterboxdNotFound[], signal?: AbortSignal) {
    return apiClient<(iLetterboxdSuggestion[] | null)[]>("users/letterboxd/suggestions/", locale, {
        method: "POST", body: JSON.stringify({films: films.map(({name, year}) => ({name, year}))}), signal
    });
}

/** From the files of the export that have the film. null: the first imports only kept its name, it can't be guessed. */
export function getNotFoundStatus(film: iLetterboxdNotFound): tLetterboxdStatus | null {
    if (film.logs.length)
        return "log";
    if (film.watched)
        return "watched";
    if (film.watchlist)
        return "watchlist";
    // only in the files of the likes, of the reviews and of the ratings: it was watched
    return film.liked || film.reviewed || film.rated ? "watched" : null;
}

export function chooseLetterboxdMedia(locale: string, {name, year}: iLetterboxdNotFound, choice: iLetterboxdChoice) {
    return apiClient<iLetterboxd>("users/letterboxd/not-found/", locale, {method: "POST", body: JSON.stringify({name, year, ...choice})});
}

export function ignoreLetterboxdFilm(locale: string, {name, year}: iLetterboxdNotFound, ignore = true) {
    return apiClient<iLetterboxd>("users/letterboxd/not-found/", locale, {method: "DELETE", body: JSON.stringify({name, year, ignore})});
}
