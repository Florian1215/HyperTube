import {ApiError} from "@/services/apiClient";

const RETRY_DELAY = 2000;

/** The server wasn't reached, or something in front of the API answered instead of it (it's restarting):
 * nothing is known about what was asked. */
export function isConnectionError(error: unknown) {
    return error instanceof TypeError || error instanceof ApiError && [502, 503, 504].includes(error.status) && !error.data?.detail;
}

/** Sends the request again after a temporary failure (network or server), until it has been tried `attempts` times. */
export default async function retry<T>(request: () => Promise<T>, attempts: number, isCancelled: () => boolean): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await request();
        } catch (error) {
            const temporary = error instanceof TypeError || error instanceof ApiError && error.status >= 500;
            if (!temporary || attempt >= attempts || isCancelled())
                throw error;
            await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));
            // the page was left, or another torrent was chosen, during the wait
            if (isCancelled())
                throw error;
        }
    }
}
