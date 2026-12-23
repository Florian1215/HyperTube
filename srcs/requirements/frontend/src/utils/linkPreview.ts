import {createHash} from "node:crypto";
import type {Metadata} from "next";
import {headers} from "next/headers";
import {iMediaDetails} from "@/types/media";
import {tListResponse} from "@/types/api";

// Server side only: the link previews are read by bots that don't run the JavaScript of the pages
export const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? "http://api:8000/api/v1/";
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

/** The page the image is drawn for, see getPreview. version: changes when the image does, the messaging apps keep the images by URL. */
export type tPreviewPage = {page: "home" | "media" | "search" | "person" | "user", version?: string} & Record<string, string | undefined>;

/** The public address of the site, or the one the page was asked on when it only runs locally. */
async function getOrigin() {
    const serverName = process.env.SERVER_NAME?.replace(/\/+$/, "");
    if (serverName && serverName !== "localhost")
        return /^\w+:\/\//.test(serverName) ? serverName : `https://${serverName}`;
    const requestHeaders = await headers();
    return `${requestHeaders.get("x-forwarded-proto") ?? "http"}://${requestHeaders.get("host")}`;
}

/** The messaging apps need the full URL of the image. */
async function previewImageUrl(page: tPreviewPage, locale: string) {
    const params = new URLSearchParams({locale});
    Object.entries(page).forEach(([key, value]) => value && params.set(key, value));
    return `${await getOrigin()}/preview.jpg?${params}`;
}

// To change with the look of the images: the messaging apps keep them by URL
const IMAGE_VERSION = "2";

/** Short name of the content of a preview */
export function previewVersion(content: (string | number | null | undefined)[]) {
    return `${IMAGE_VERSION}-${createHash("sha1").update(content.join()).digest("hex").slice(0, 8)}`;
}

function truncate(text: string) {
    const clean = text.replace(/\s+/g, " ").trim();
    return clean.length > DESCRIPTION_MAX_LENGTH ? `${clean.slice(0, DESCRIPTION_MAX_LENGTH - 1).trimEnd()}…` : clean;
}

/** Open Graph and Twitter tags: the card shown by the messaging apps and the social networks for a link. */
export async function linkPreview({title, description, page, locale}: {title: string, description: string, page: tPreviewPage, locale: string}): Promise<Metadata> {
    const url = await previewImageUrl(page, locale);
    const text = truncate(description);

    return {
        openGraph: {type: "website", siteName: SITE_NAME, title, description: text, images: [{url, type: "image/jpeg", width: 1280, height: 720}]},
        twitter: {card: "summary_large_image", title, description: text, images: [url]},
    };
}

export function getFeatured(locale: string) {
    return Promise.all((["movies", "series"] as const).map((type) => fetchApi<tListResponse<iMediaDetails>>(`${type}/featured/`, locale)))
        .then((lists) => lists.flatMap((list) => list?.results ?? [])
            .sort((a, b) => (b.feature_at ?? "").localeCompare(a.feature_at ?? "")));
}
