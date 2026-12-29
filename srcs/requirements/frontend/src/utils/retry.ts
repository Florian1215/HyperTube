import {ApiError} from "@/services/apiClient";

const RETRY_DELAY = 2000;

export function isConnectionError(error: unknown) {
    return error instanceof TypeError || error instanceof ApiError && [502, 503, 504].includes(error.status) && !error.data?.detail;
}

export default async function retry<T>(request: () => Promise<T>, attempts: number, isCancelled: () => boolean): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await request();
        } catch (error) {
            const temporary = error instanceof TypeError || error instanceof ApiError && error.status >= 500;
            if (!temporary || attempt >= attempts || isCancelled())
                throw error;
            await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));
            if (isCancelled())
                throw error;
        }
    }
}
