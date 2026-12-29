import {iToken, iUser} from "@/types/user";
import useApiQuery, {useApiInfiniteQuery} from "@/hooks/useApiQuery";
import {tListResponse} from "@/types/api";
import apiClient, {ApiError} from "@/services/apiClient";
import {saveTokens} from "@/services/auth.service";
import {iLibraryMedia, iMedia, iMediaActivity} from "@/types/media";
import {useDebounce} from "use-debounce";
import {iSort, tMedia} from "@/types/utils";

export function getUser(locale: string, userId: string) {
    return apiClient<iUser>(`users/${userId}/`, locale);
}

export function followUser(locale: string, userId: number, follow: boolean) {
    return apiClient<iUser>(`users/${userId}/follow/`, locale, {method: follow ? "POST" : "DELETE"});
}

export function useUser(userId: string, enabled=true, viewerId?: number) {
    return useApiQuery(
        ["user", userId, viewerId],
        (locale: string) => getUser(locale, userId),
        enabled
    );
}

export function blockUser(locale: string, userId: number, block: boolean) {
    return apiClient<iUser>(`users/${userId}/block/`, locale, {method: block ? "POST" : "DELETE"});
}

export function useBlockedUsers(enabled = true) {
    return useApiInfiniteQuery<iUser>(
        ["user-blocked"],
        (locale, page, signal) => apiClient<tListResponse<iUser>>(`users/blocked/?page=${page}`, locale, {signal}),
        enabled
    );
}

export type tFollowList = "following" | "followers";

export function useUserFollows(userId: number | undefined, list: tFollowList) {
    return useApiInfiniteQuery<iUser>(
        ["user-follows", userId, list],
        (locale, page, signal) => apiClient<tListResponse<iUser>>(`users/${userId}/${list}/?page=${page}`, locale, {signal}),
        !!userId
    );
}

export function useUsersSearch(search: string, enabled = true, viewerId?: number, page = 1) {
    const [debouncedQuery] = useDebounce(search, 200);

    return useApiQuery(
        ["users", debouncedQuery, viewerId, page],
        (locale, signal) => apiClient<tListResponse<iUser>>(`users/?search=${encodeURIComponent(debouncedQuery)}&page=${page}`, locale, {signal}),
        enabled
    );
}

export function useUserHistory(userId?: number, type?: tMedia, page = 1) {
    const params = new URLSearchParams({page: String(page)});
    if (type)
        params.set("type", type);

    return useApiQuery(
        ["user-media-history", userId, type, page],
        (locale: string) => apiClient<tListResponse<iMedia>>(`users/${userId}/history/?${params.toString()}`, locale),
        !!userId
    );
}

export function useContinueWatching(userId?: number) {
    return useApiQuery(
        ["user-media-history", userId, "continue"],
        (locale: string) => apiClient<tListResponse<iMedia>>(`users/${userId}/continue-watching/`, locale),
        !!userId
    );
}

export function useComingSoon(userId?: number) {
    return useApiQuery(
        ["user-watchlist", userId, "coming-soon"],
        (locale: string) => apiClient<tListResponse<iMedia>>(`users/${userId}/coming-soon/`, locale),
        !!userId
    );
}

export function useUserWatchlist(userId?: number, page = 1) {
    return useApiQuery(
        ["user-watchlist", userId, page],
        (locale: string) => apiClient<tListResponse<iMedia>>(`users/${userId}/watchlist/?page=${page}`, locale),
        !!userId
    );
}

export type tLibrary = "history" | "watchlist";

/** Empty when it isn't filtered. year: "2024", or "2020s" for the decade; rating: the lowest one; language: the original one;
 * viewed: the year when the user watched it; liked: "1" for the ones liked by the user;
 * user_rating: the stars given by the user who is looking at the list, "none" for the medias without any. */
export interface iLibraryFilters {
    year: string
    rating: string
    language: string
    viewed: string
    liked: string
    user_rating: string
}

type tLibraryParams = iLibraryFilters & {search: string, type?: tMedia, genres: number[], sort: iSort};
type tLibraryResponse = tListResponse<iLibraryMedia> & {years: string[], languages: string[], viewed_years: number[], has_letterboxd: boolean, has_user_ratings: boolean, has_owner_ratings: boolean};

/** The medias of a list of the user, each one once, filtered and sorted by the API. */
export function useUserLibrary(userId: number, list: tLibrary, {search, type, genres, sort, ...filters}: tLibraryParams) {
    const [debouncedSearch] = useDebounce(search.trim(), 200);
    const params = new URLSearchParams();
    if (debouncedSearch)
        params.set("search", debouncedSearch);
    if (type)
        params.set("type", type);
    if (genres.length > 0)
        params.set("genres", genres.join(","));
    Object.entries(filters).forEach(([name, value]) => value && params.set(name, value));
    if (!sort.type && !sort.side)
        params.set("order", "asc");
    if (sort.type) {
        // first side: from A to Z, but the newest and the best rated first
        params.set("sort", sort.type);
        params.set("order", (sort.type === "title") === sort.side ? "asc" : "desc");
    }
    const query = params.toString();

    return useApiInfiniteQuery<iLibraryMedia, tLibraryResponse>(
        ["user-library", userId, list, query],
        (locale, page, signal) => apiClient(`users/${userId}/library/${list}/?${query}&page=${page}`, locale, {signal}),
        true,
        true
    );
}

export function useFollowingActivity(userId?: number) {
    return useApiQuery(
        ["user-media-history", "following", userId],
        (locale: string) => apiClient<tListResponse<iMediaActivity>>("users/following/activity/", locale),
        !!userId
    );
}

export function updateOwnActivity(locale: string, userId: number, show: boolean) {
    return apiClient<iUser>(`users/${userId}/`, locale, {method: "PATCH", body: JSON.stringify({show_own_activity: show})});
}

export function patchUser(locale: string, data: string[], userId?: number | string) {
    const updateData: Record<string, string> = {};

    if (data.length === 2) {
        updateData[data[0]] = data[1];
    } else {
        ["username"].forEach((field, index) => {
            const newValue = data[index].trim();
            if (newValue)
                updateData[field] = newValue;
        })
    }
    return apiClient<iUser>(`users/${userId}/`, locale, {method: "PATCH", body: JSON.stringify(updateData)});
}

export const PICTURE_MAX_SIZE_MB = 5;
export const PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export function uploadProfilePicture(locale: string, userId: number, file: File) {
    const data = new FormData();

    data.append("file", file);
    return apiClient<iUser>(`users/${userId}/profile-picture/`, locale, {method: "POST", body: data});
}

/** Signs out the other devices: this one gets the tokens of a new session. */
export async function postNewPassword(locale: string, data: string[]) {
    try {
        const tokens = await apiClient<iToken>("users/me/password/", locale, {method: "POST", body: JSON.stringify({current_password: data[0], new_password: data[1]})});
        saveTokens(tokens);
        return tokens;
    } catch (error) {
        // the errors are displayed under the field of the form with the same name
        if (error instanceof ApiError && error.data)
            error.data = Object.fromEntries(Object.entries(error.data).map(([key, value]) => [key.replace("_", "-"), value]));
        throw error;
    }
}

export async function closeOtherSessions(locale: string) {
    const tokens = await apiClient<iToken>("users/me/sessions/", locale, {method: "DELETE"});
    saveTokens(tokens);
    return tokens;
}

export function deleteUser(locale: string, userId: number) {
    return apiClient<void>(`users/${userId}/`, locale, {method: "DELETE"});
}
