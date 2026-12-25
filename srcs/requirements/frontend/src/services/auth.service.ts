import apiClient from "@/services/apiClient";
import {iToken} from "@/types/user";

export function postLogin(locale: string, data: string[]) {
    return apiClient<iToken>("auth/login/", locale, {method: "POST", body: JSON.stringify({username: data[0].trim(), password: data[1]})});
}

export function postRegister(locale: string, data: string[]) {
    return apiClient<iToken>("users/", locale, {method: "POST", body: JSON.stringify({username: data[0].trim(), password: data[1]})});
}

export function saveTokens(tokens: iToken) {
    localStorage.setItem("access", tokens.access);
    localStorage.setItem("refresh", tokens.refresh);
}

/** Closes the session on the server: its tokens would still work otherwise. The user is signed out here even if it fails. */
export function postLogout(refresh: string) {
    return apiClient<void>("auth/logout/", undefined, {method: "POST", body: JSON.stringify({refresh}), keepalive: true});
}

/** One refresh at a time for all the tabs, that share the same tokens. Browsers only have the locks over HTTPS. */
async function lockRefresh(refresh: () => Promise<void>): Promise<void> {
    if (navigator.locks)
        await navigator.locks.request("refresh-token", refresh);
    else
        await refresh();
}

let refreshPromise: Promise<void> | null = null;

/** sentAccess: the access token that was refused. */
export function refreshAccessToken(locale: string, sentAccess: string | null) {
    refreshPromise ??= lockRefresh(async () => {
        const refreshToken = localStorage.getItem("refresh");
        const access = localStorage.getItem("access");

        // another tab got a new one during the wait
        if (access && access !== sentAccess)
            return;
        if (!refreshToken)
            throw new Error("No refresh token");
        try {
            const res = await apiClient<iToken>("auth/refresh/", locale, {method: "POST", body: JSON.stringify({refresh: refreshToken})});
            // signed out, or in with another account, during the request
            if (res && localStorage.getItem("refresh") === refreshToken)
                saveTokens(res);
        } catch (error) {
            // refused because another tab opened a new session meanwhile (password changed): its tokens are used
            const current = localStorage.getItem("refresh");
            if (current === null || current === refreshToken)
                throw error;
        }
    }).finally(() => {
        refreshPromise = null;
    });
    return refreshPromise;
}

export function approveTvLogin(locale: string, code: string) {
    return apiClient<{status: string}>(`auth/tv/${encodeURIComponent(code)}/approve/`, locale, {method: "POST"});
}
