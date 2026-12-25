import apiClient from "@/services/apiClient";
import {iToken} from "@/types/user";

export function postLogin(locale: string, data: string[]) {
    return apiClient<iToken>("auth/login/", locale, {method: "POST", body: JSON.stringify({username: data[0].trim(), password: data[1]})});
}

export function postRegister(locale: string, data: string[]) {
    return apiClient<iToken>("users/", locale, {method: "POST", body: JSON.stringify({username: data[0].trim(), password: data[1]})});
}

let refreshPromise: Promise<void> | null = null;

export function refreshAccessToken(locale: string) {
    const refreshToken = localStorage.getItem("refresh");

    if (refreshPromise)
        return refreshPromise;

    if (!refreshToken)
        return Promise.reject(new Error("No refresh token"));

    if (refreshToken) {
        refreshPromise = apiClient<iToken>("auth/refresh/", locale, {method: "POST", body: JSON.stringify({refresh: refreshToken})})
            .then((res) => {
                // signed out, or in with another account, during the request
                if (!res || localStorage.getItem("refresh") !== refreshToken)
                    return;
                localStorage.setItem("access", res.access);
                // the API gives a new one at each refresh
                if (res.refresh)
                    localStorage.setItem("refresh", res.refresh);
            }).finally(() => {
                refreshPromise = null;
            });
        return refreshPromise;
    }
}

export function approveTvLogin(locale: string, code: string) {
    return apiClient<{status: string}>(`auth/tv/${encodeURIComponent(code)}/approve/`, locale, {method: "POST"});
}
