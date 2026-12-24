"use client";

import React from "react";
import {useTranslations} from "next-intl";
import ModalLayout from "@/components/layout/ModalLayout";
import {LetterboxdIcon, UpRightArrowIcon} from "@/components/Icons";
import {TitleMedia} from "@/components/Title";
import {Backdrop, FilmStatus, LIST_CLASS} from "@/app/settings/LetterboxdFilm";
import {getLetterboxdFilmUrl, iLetterboxdDifferences} from "@/services/letterboxd.service";

/** The movies watched or in the watchlist here, but not on Letterboxd, with a link that opens their page there. */
export default function LetterboxdDifferencesModal({differences, closeAction}: {differences: iLetterboxdDifferences, closeAction: () => void}) {
    const t = useTranslations("settings.letterboxd");
    const rows = [
        ...differences.to_log.map((film) => ({film, type: "log" as const})),
        ...differences.to_watchlist.map((film) => ({film, type: "watchlist" as const})),
    ];

    return (<ModalLayout title={t("differences", {count: rows.length})} onCloseAction={closeAction} addMaxWTitle={false}>
        <div className="flex flex-col w-full sm:w-[min(40rem,85vw)] max-h-[75dvh]">
            {/* the rows share their columns, for the icons and the links to be aligned */}
            <ul className={`${LIST_CLASS} divide-y divide-gray sm:grid sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:gap-x-4 content-start`}>
                {rows.map(({film, type}) => <li key={`${type}-${film.id}`} className="flex sm:grid sm:grid-cols-subgrid sm:col-span-full items-center gap-x-3 py-2">
                    <Backdrop media={film}/>
                    {/* the link is under the title on mobile, to leave it enough space */}
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:contents items-center gap-x-2 gap-y-1.5 flex-1 min-w-0">
                        <div className="min-w-0" title={film.title}>
                            <TitleMedia media={film} tag="h3" tightTruncate={true} className="text-3xl sm:text-4xl" expClassName="text-xs sm:text-base xl:text-base"/>
                        </div>
                        <FilmStatus status={type === "log" ? "watched" : "watchlist"} className=""/>
                        <a href={getLetterboxdFilmUrl(film.id)} target="_blank" rel="noopener noreferrer"
                           className="flex items-center gap-1 sm:gap-2 col-span-2 sm:col-span-1 w-fit sm:w-full max-w-full text-[0.6875rem] sm:text-sm font-semibold hover:text-accent">
                            <LetterboxdIcon className="h-2.5 sm:h-3.5 w-auto shrink-0"/>
                            <span className="truncate">{t(type === "log" ? "logFilm" : "addToWatchlist")}</span>
                            <span className="shrink-0 sm:ml-auto"><UpRightArrowIcon size={11} color="current"/></span>
                        </a>
                    </div>
                </li>)}
            </ul>
        </div>
    </ModalLayout>);
}
