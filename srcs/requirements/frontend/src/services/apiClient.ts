import {refreshAccessToken} from "@/services/auth.service";

type ApiOptions = RequestInit & {body?: unknown};
export const API_URL = "/api/v1/";
export const SESSION_EXPIRED_EVENT = "session-expired";

export function getApiFileUrl(path: string) {
    return /^(https?:)?\/\//.test(path) || path.startsWith("/") ? path : `${API_URL}${path}`;
}

/** The refresh token itself is refused. Any other failure (network, API down, too many requests) says nothing about the session. */
function isSessionOver(error: unknown) {
    return error instanceof ApiError ? error.status === 400 || error.status === 401 : localStorage.getItem("refresh") === null;
}

/** retried: the request was already sent again after a refresh, it's not done twice. */
export default async function apiClient<T>(endpoint: string, locale?: string, options?: ApiOptions, retried = false): Promise<T> {
    const token = localStorage.getItem("access");
    if (!locale)
        locale = "en";

    const response = await fetch(
        `${API_URL}${endpoint}`,
        {
            ...options,
            headers: {
                ...(!(options?.body instanceof FormData) && {"Content-Type": "application/json"}),
                "Accept-Language": locale,
                ...(token && {
                    Authorization: `Bearer ${token}`,
                }),
            },
            body: options?.body,
            signal: options?.signal,
        }
    );

    const data = await response.json().catch(() => null);
    if (!response.ok) {
        if (data?.code === "token_not_valid" && endpoint !== 'auth/refresh/' && !retried) {
            try {
                await refreshAccessToken(locale, token);
            } catch (error) {
                if (!isSessionOver(error))
                    throw error;
                const notify = localStorage.getItem("access") !== null;
                localStorage.removeItem("access");
                localStorage.removeItem("refresh");
                if (notify)
                    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
            }
            return apiClient<T>(endpoint, locale, options, true);
        }
        throw new ApiError(response.status, data);
    } else
        return data;
}

export class ApiError extends Error {
    status: number;
    data?: Record<string, string>;

    constructor(status: number, data?: Record<string, string>) {
        let unknownErrorMessage = "Unknown error";
        if (status === 401)
            unknownErrorMessage = "Unauthorized";
        else if (status === 403)
            unknownErrorMessage = "Forbidden";
        else if (status === 404)
            unknownErrorMessage = "Not found";
        super(`[${status}] ${data?.detail || data?.message || unknownErrorMessage}`);

        this.name = "ApiError";
        this.status = status;
        this.data = data;
    }
}
