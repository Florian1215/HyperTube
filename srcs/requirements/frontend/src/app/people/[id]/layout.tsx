import React from "react";
import type {Metadata} from "next";
import {getLocale, getTranslations} from "next-intl/server";
import {iPerson} from "@/types/media";
import {fetchApi, linkPreview} from "@/utils/linkPreview";

/** The preview of a link to a person: their name, their biography, their picture and two of their medias. */
export async function generateMetadata({params}: {params: Promise<{id: string}>}): Promise<Metadata> {
    const {id} = await params;
    if (!/^\d+$/.test(id))
        return {};
    const locale = await getLocale();
    const t = await getTranslations("meta");
    const person = await fetchApi<iPerson>(`people/${id}/`, locale);
    if (!person)
        return {};

    return linkPreview({
        title: person.name,
        description: person.biography || t("personDescription", {name: person.name}),
        page: {page: "person", id},
        locale,
    });
}

export default function PersonLayout({children}: {children: React.ReactNode}) {
    return children;
}
