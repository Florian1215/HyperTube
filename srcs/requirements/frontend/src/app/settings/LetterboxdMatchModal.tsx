"use client";

import React, {useState} from "react";
import {useTranslations} from "next-intl";
import ModalLayout from "@/components/layout/ModalLayout";
import Button from "@/components/ui/Button/Button";
import RadioButton from "@/components/ui/Button/RadioButton";
import LoadingImage from "@/components/ui/LoadingImage";
import {getNotFoundStatus, iLetterboxdChoice, iLetterboxdNotFound, tLetterboxdStatus, useLetterboxdSearch} from "@/services/letterboxd.service";
import {iMedia} from "@/types/media";

const STATUSES: tLetterboxdStatus[] = ["log", "watched", "watchlist"];
const INPUT_CLASS = "block w-full mt-1 py-1 bg-dwhite text-dblack border-b focus:border-b-2";

const toDateInput = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** The dates of Letterboxd, to correct when they are wrong. */
function getDates(film: iLetterboxdNotFound, today: string): Record<tLetterboxdStatus, string[]> {
    return {
        log: film.logs.length ? film.logs : [film.watched ?? today],
        watched: [film.watched ?? film.logs[0] ?? ""],
        watchlist: [film.watchlist ?? today],
    };
}

/** Finds a film that the import didn't: the user searches it, then checks how and when it was watched. */
export default function LetterboxdMatchModal({film, saveAction, closeAction}: {film: iLetterboxdNotFound, saveAction: (choice: iLetterboxdChoice) => Promise<boolean>, closeAction: () => void}) {
    const t = useTranslations("settings.letterboxd");
    const today = toDateInput(new Date());
    const [query, setQuery] = useState(film.name);
    const [media, setMedia] = useState<iMedia | null>(null);
    const [status, setStatus] = useState(getNotFoundStatus(film));
    const [dates, setDates] = useState(() => getDates(film, today));
    const [saving, setSaving] = useState(false);
    const {results, isLoading} = useLetterboxdSearch(query);
    const chosenDates = dates[status].filter(Boolean);
    // a film marked as watched can have no date
    const isValid = !!media && (status === "watched" || chosenDates.length === dates[status].length);

    const save = async () => {
        if (!media)
            return;
        setSaving(true);
        if (await saveAction({type: media.type, id: Number(media.id), status, dates: chosenDates}))
            closeAction();
        else
            setSaving(false);
    };

    return (<ModalLayout title={t("findTitle")} onCloseAction={closeAction}>
        <div className="flex flex-col gap-5 w-full sm:w-md max-h-[75dvh] overflow-y-auto">
            <p className="font-semibold">{film.name} {film.year && <span className="font-light text-gray">{film.year}</span>}</p>
            <label className="block w-full">
                <span className="text-sm">{t("search")}</span>
                <input type="search" value={query} autoFocus className={INPUT_CLASS} onChange={(e) => {
                    setQuery(e.target.value);
                    setMedia(null);
                }}/>
            </label>
            <ul className="w-full h-60 shrink-0 overflow-y-auto divide-y divide-gray/30 relative">
                {isLoading ? <li className="custom-loading"/> : results.length === 0 ? <li className="py-2 text-sm text-gray">{t(query.trim() ? "noResult" : "searchHint")}</li> :
                    results.map((result) => <li key={`${result.type}-${result.id}`}>
                        <button type="button" aria-pressed={media === result} onClick={() => setMedia(result)}
                                className={`flex items-center gap-3 w-full p-2 text-left text-sm rounded-sm ${media === result ? "bg-dblack text-dwhite" : "hover:bg-dwhite-light"}`}>
                            <span className="relative w-8 h-12 shrink-0 overflow-hidden rounded-sm bg-gray/30">
                                {result.poster_url && <LoadingImage className="size-full object-cover" src={result.poster_url} alt="" width={64} height={96}/>}
                            </span>
                            <span className="flex-1 min-w-0 truncate font-semibold">{result.title}</span>
                            <span className="shrink-0 text-xs text-gray">{[t(result.type === "series" ? "serie" : "movie"), result.year].filter(Boolean).join(" · ")}</span>
                        </button>
                    </li>)}
            </ul>
            <div className="flex gap-2">
                {STATUSES.map((name) => <RadioButton key={name} selected={status === name} onClick={() => setStatus(name)}>{t(`status.${name}`)}</RadioButton>)}
            </div>
            {dates[status].map((date, i) => <label key={`${status}-${i}`} className="block w-full">
                <span className="text-sm">{t(status === "watchlist" ? "addedDate" : "watchedDate")}</span>
                <input type="date" value={date} max={today} className={INPUT_CLASS}
                       onChange={(e) => setDates({...dates, [status]: dates[status].map((old, j) => j === i ? e.target.value : old)})}/>
            </label>)}
            <Button className="w-full shrink-0" onClick={isValid && !saving ? () => void save() : undefined}>{t("add")}</Button>
        </div>
    </ModalLayout>);
}
