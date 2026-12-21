import type {Metadata} from "next";
import {iMediaDetails} from "@/types/media";
import {tListResponse} from "@/types/api";

// Server side only: the link previews are read by bots that don't run the JavaScript of the pages
const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? "http://api:8000/api/v1/";
const CACHE_SECONDS = 300;
const TIMEOUT_MS = 3000;
const DESCRIPTION_MAX_LENGTH = 200;
export const SITE_NAME = "Hypertube";

/** The answer of the API, or nothing: a preview without the media is better than a page that fails. */
export async function fetchApi<T>(path: string, locale: string): Promise<T | undefined> {
    try {
        const res = await fetch(`${API_INTERNAL_URL}${path}`, {
            headers: {"Accept-Language": locale},
            next: {revalidate: CACHE_SECONDS},
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        return res.ok ? await res.json() as T : undefined;
    } catch {
        return undefined;
    }
}

/** The original TMDB backdrops weigh several MB: the messaging apps drop the images that are too heavy. */
function previewImage(url?: string | null) {
    return url ? url.replace("/t/p/original/", "/t/p/w1280/") : undefined;
}

function truncate(text: string) {
    const clean = text.replace(/\s+/g, " ").trim();
    return clean.length > DESCRIPTION_MAX_LENGTH ? `${clean.slice(0, DESCRIPTION_MAX_LENGTH - 1).trimEnd()}…` : clean;
}

/** Open Graph and Twitter tags: the card shown by the messaging apps and the social networks for a link. */
export function linkPreview({title, description, images}: {title: string, description: string, images: (string | null | undefined)[]}): Metadata {
    const urls = [...new Set(images.map(previewImage).filter((url): url is string => !!url))];
    const text = truncate(description);

    return {
        openGraph: {type: "website", siteName: SITE_NAME, title, description: text, images: urls.map((url) => ({url, width: 1280, height: 720}))},
        twitter: {card: urls.length ? "summary_large_image" : "summary", title, description: text, images: urls},
    };
}

export function getFeatured(locale: string) {
    return Promise.all((["movies", "series"] as const).map((type) => fetchApi<tListResponse<iMediaDetails>>(`${type}/featured/`, locale)))
        .then((lists) => lists.flatMap((list) => list?.results ?? [])
            .sort((a, b) => (b.feature_at ?? "").localeCompare(a.feature_at ?? "")));
}
