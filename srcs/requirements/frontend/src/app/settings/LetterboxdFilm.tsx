"use client";

import React from "react";
import {useLocale, useTranslations} from "next-intl";
import {BookmarkIcon, EyeIcon} from "@/components/Icons";
import HoverEffect from "@/components/ui/HoverEffect";
import LoadingImage from "@/components/ui/LoadingImage";
import {tLetterboxdStatus} from "@/services/letterboxd.service";

export const POPUP_CLASS = "flex flex-col w-full sm:w-[min(50rem,85vw)] max-h-[75dvh]";
export const LIST_CLASS = "flex-1 min-h-0 pr-3 overflow-y-auto";
export const ROW_CLASS = "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_1.25rem] gap-3 sm:gap-4 items-start lg:items-center";
export const BACKDROP_CLASS = "relative w-24 sm:w-28 aspect-3/2 shrink-0";

export function FilmTitle({title, year}: {title: string, year: string}) {
    return (<span className="flex items-baseline gap-1.5 min-w-0" title={title}>
        <span className="truncate font-semibold">{title}</span>
        {year && <span className="shrink-0 font-light text-gray">{year}</span>}
    </span>);
}

export function Backdrop({media, disabled}: {media: {backdrop_url: string}, disabled?: boolean}) {
    return (<div className={BACKDROP_CLASS}>
        <HoverEffect className="absolute inset-0" innerClassName="overflow-hidden border rounded-media" disabled={disabled}>
            {media.backdrop_url ?
                <LoadingImage key={media.backdrop_url} className="size-full object-cover" src={media.backdrop_url} alt="" width={300} height={169}/> :
                <div className="size-full bg-gray"/>}
            <div className="custom-noise opacity-30"/>
        </HoverEffect>
    </div>);
}

export function FilmStatus({status, date, className}: {status: tLetterboxdStatus, date?: string | null, className: string}) {
    const t = useTranslations("settings.letterboxd");
    const locale = useLocale();
    const day = date && new Date(date.length === 10 ? `${date}T12:00` : date);

    return (<span title={t(`status.${status}`)} className={`flex items-center gap-1.5 text-xs text-gray whitespace-nowrap ${className}`}>
        {status === "watchlist" ? <BookmarkIcon size={18} color="current"/> : <EyeIcon size={18} color="current"/>}
        <span className="sr-only">{t(`status.${status}`)}</span>
        {day && day.toLocaleDateString(locale, {day: "numeric", month: "short", year: "numeric"})}
    </span>);
}
