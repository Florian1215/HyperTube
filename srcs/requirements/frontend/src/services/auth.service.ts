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

export function postLogout(refresh: string) {
    return apiClient<void>("auth/logout/", undefined, {method: "POST", body: JSON.stringify({refresh}), keepalive: true});
}

async function lockRefresh(refresh: () => Promise<void>): Promise<void> {
    if (navigator.locks)
        await navigator.locks.request("refresh-token", refresh);
    else
        await refresh();
}

let refreshPromise: Promise<void> | null = null;

export function refreshAccessToken(locale: string, sentAccess: string | null) {
    refreshPromise ??= lockRefresh(async () => {
        const refreshToken = localStorage.getItem("refresh");
        const access = localStorage.getItem("access");

        if (access && access !== sentAccess)
            return;
        if (!refreshToken)
            throw new Error("No refresh token");
        try {
            const res = await apiClient<iToken>("auth/refresh/", locale, {method: "POST", body: JSON.stringify({refresh: refreshToken})});
            if (res && localStorage.getItem("refresh") === refreshToken)
                saveTokens(res);
        } catch (error) {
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
