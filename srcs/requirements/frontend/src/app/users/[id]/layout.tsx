import React from "react";
import type {Metadata} from "next";
import {getLocale, getTranslations} from "next-intl/server";
import {iUser} from "@/types/user";
import {fetchApi, linkPreview} from "@/utils/linkPreview";

/** The preview of a link to a profile: the last medias watched, when the history of the user is public. */
export async function generateMetadata({params}: {params: Promise<{id: string}>}): Promise<Metadata> {
    const {id} = await params;
    if (!/^\d+$/.test(id))
        return {};
    const locale = await getLocale();
    const t = await getTranslations("meta");
    const user = await fetchApi<iUser>(`users/${id}/`, locale);
    if (!user)
        return {};

    return linkPreview({
        title: user.username,
        description: t("userDescription", {username: user.username}),
        page: {page: "user", id},
        locale,
    });
}

export default function UserLayout({children}: {children: React.ReactNode}) {
    return children;
}
