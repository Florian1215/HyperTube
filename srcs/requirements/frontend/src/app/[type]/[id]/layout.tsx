import React from "react";
import type {Metadata} from "next";
import {getLocale, getTranslations} from "next-intl/server";
import {iMediaDetails} from "@/types/media";
import {fetchApi, linkPreview, previewVersion} from "@/utils/linkPreview";

/** The preview of a link to a movie or a series: its title, its summary and its backdrop. */
export async function generateMetadata({params}: {params: Promise<{type: string, id: string}>}): Promise<Metadata> {
    const {type, id} = await params;
    if ((type !== "movies" && type !== "series") || !/^\d+$/.test(id))
        return {};
    const locale = await getLocale();
    const t = await getTranslations("meta");
    const media = await fetchApi<iMediaDetails>(`${type}/${id}/`, locale);
    if (!media)
        return {};

    return linkPreview({
        title: media.year ? `${media.title} (${media.year})` : media.title,
        description: media.summary || t("mediaDescription", {title: media.title}),
        page: {page: "media", type, id, version: previewVersion([media.backdrop_url])},
        locale,
    });
}

export default function MediaLayout({children}: {children: React.ReactNode}) {
    return children;
}
