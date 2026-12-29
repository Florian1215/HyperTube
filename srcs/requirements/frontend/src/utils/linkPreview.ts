import {createHash} from "node:crypto";
import type {Metadata} from "next";
import {headers} from "next/headers";
import {iMediaDetails} from "@/types/media";
import {tListResponse} from "@/types/api";

export const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? "http://api:8000/api/v1/";
const CACHE_SECONDS = 300;
const TIMEOUT_MS = 3000;
const DESCRIPTION_MAX_LENGTH = 200;
export const SITE_NAME = "Hypertube";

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

export type tPreviewPage = {page: "home" | "media" | "search" | "person" | "user", version?: string} & Record<string, string | undefined>;

async function getOrigin() {
    const serverName = process.env.SERVER_NAME?.replace(/\/+$/, "");
    if (serverName && serverName !== "localhost")
        return /^\w+:\/\//.test(serverName) ? serverName : `https://${serverName}`;
    const requestHeaders = await headers();
    return `${requestHeaders.get("x-forwarded-proto") ?? "http"}://${requestHeaders.get("host")}`;
}

async function previewImageUrl(page: tPreviewPage, locale: string) {
    const params = new URLSearchParams({locale});
    Object.entries(page).forEach(([key, value]) => value && params.set(key, value));
    return `${await getOrigin()}/preview.jpg?${params}`;
}

const IMAGE_VERSION = "2";

export function previewVersion(content: (string | number | null | undefined)[]) {
    return `${IMAGE_VERSION}-${createHash("sha1").update(content.join()).digest("hex").slice(0, 8)}`;
}

function truncate(text: string) {
    const clean = text.replace(/\s+/g, " ").trim();
    return clean.length > DESCRIPTION_MAX_LENGTH ? `${clean.slice(0, DESCRIPTION_MAX_LENGTH - 1).trimEnd()}…` : clean;
}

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
