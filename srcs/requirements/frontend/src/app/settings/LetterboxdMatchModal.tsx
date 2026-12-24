"use client";

import React, {useEffect, useRef, useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import {CrossIcon, RightIcon} from "@/components/Icons";
import CloseButton from "@/components/ui/Button/CloseButton";
import RadioButton from "@/components/ui/Button/RadioButton";
import {useItems} from "@/services/medias.service";
import {MEDIA_TYPES, tMedia} from "@/types/utils";
import ModalLayout from "@/components/layout/ModalLayout";
import Button from "@/components/ui/Button/Button";
import IconButton from "@/components/ui/Button/IconButton";
import SmallText from "@/components/ui/SmallText";
import {TitleMedia} from "@/components/Title";
import {Backdrop, BACKDROP_CLASS, FilmStatus, FilmTitle, LIST_CLASS, POPUP_CLASS, ROW_CLASS} from "@/app/settings/LetterboxdFilm";
import {getLetterboxdSuggestions, getNotFoundKey, getNotFoundStatus, iLetterboxdAccepted, iLetterboxdChoice, iLetterboxdNotFound, iLetterboxdSuggestion,
    LETTERBOXD_SUGGESTIONS_SIZE} from "@/services/letterboxd.service";

const COLUMNS_CLASS = `${ROW_CLASS} lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_6.5rem_1.25rem]`;
const MENU_WIDTH = 448;
const MENU_HEIGHT = 440;
const MENU_MARGIN = 8;
// the space of a title from the top of the list, under the names of the columns
const ROW_TOP = 72;

/** Imported as it is on Letterboxd: logged, watched or in the watchlist, with its dates. */
function getChoice(film: iLetterboxdNotFound, media: iLetterboxdSuggestion): iLetterboxdChoice | null {
    const status = getNotFoundStatus(film);
    if (!status)
        return null;
    const dates: (string | null)[] = {log: film.logs, watched: [film.watched], watchlist: [film.watchlist]}[status];

    return {type: media.type, id: Number(media.id), status, dates: dates.filter((date): date is string => !!date)};
}

/** The films that the import didn't find, next to the closest ones of HyperTube: each one can be changed, then all are imported. */
export default function LetterboxdMatchModal({films, progress, acceptAction, ignoreAction, closeAction}: {
    films: iLetterboxdNotFound[],
    progress: {done: number, total: number} | null,
    acceptAction: (accepted: iLetterboxdAccepted[]) => void,
    ignoreAction: (film: iLetterboxdNotFound) => void,
    closeAction: () => void
}) {
    const t = useTranslations("settings.letterboxd");
    const locale = useLocale();
    const [searchedFilms] = useState(films);
    // null: the search failed
    const [suggestions, setSuggestions] = useState<Record<string, iLetterboxdSuggestion[] | null>>({});
    // null: not imported
    const [changes, setChanges] = useState<Record<string, iLetterboxdSuggestion | null>>({});
    const [openKey, setOpenKey] = useState<string | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        const search = async () => {
            for (let i = 0; i < searchedFilms.length && !controller.signal.aborted; i += LETTERBOXD_SUGGESTIONS_SIZE) {
                const page = searchedFilms.slice(i, i + LETTERBOXD_SUGGESTIONS_SIZE);
                // the user can still search the films of a request that failed
                const results = await getLetterboxdSuggestions(locale, page, controller.signal).catch(() => null);
                if (!controller.signal.aborted)
                    setSuggestions((prev) => ({...prev, ...Object.fromEntries(page.map((film, j) => [getNotFoundKey(film), results?.[j] ?? null]))}));
            }
        };

        void search();
        return () => controller.abort();
    }, [searchedFilms, locale]);

    const rows = films.map((film) => {
        const key = getNotFoundKey(film);
        return {film, key, media: key in changes ? changes[key] : suggestions[key]?.[0] ?? null};
    });
    const loading = rows.some(({key}) => suggestions[key] === undefined);
    const count = rows.filter(({film, media}) => media && getNotFoundStatus(film)).length;
    const unknown = rows.filter(({film}) => !getNotFoundStatus(film)).length;

    // the films whose search failed stay in the list, and the ones without a known file until the next import
    const acceptAll = () => acceptAction(rows.filter(({film, key, media}) => getNotFoundStatus(film) && (media || key in changes || suggestions[key]))
        .map(({film, key, media}) => ({film, choice: media && getChoice(film, media), ignored: key in changes})));

    // the menu open can already be the one of another film
    const closeMenu = (key: string) => setOpenKey((current) => current === key ? null : current);

    // Escape and a click outside only close the menu when it's open
    return (<ModalLayout title={t("notFound", {count: rows.length})} onCloseAction={openKey ? undefined : closeAction} addMaxWTitle={false}>
        <div className={POPUP_CLASS}>
            <div data-match-list className={LIST_CLASS}>
                <div className={`${COLUMNS_CLASS} sticky top-0 z-10 pb-2 bg-dwhite text-xs text-gray`}>
                    <span>Letterboxd</span>
                    <span>HyperTube</span>
                </div>
                <ul className="divide-y divide-gray/30 text-sm">
                    {rows.map(({film, key, media}) => <MatchRow key={key} film={film} media={media} suggestions={suggestions[key] === null ? [] : suggestions[key]} open={openKey === key} disabled={!!progress}
                        toggleAction={() => setOpenKey(openKey === key ? null : key)} closeAction={() => closeMenu(key)}
                        chooseAction={(media) => {
                            setChanges((prev) => ({...prev, [key]: media}));
                            closeMenu(key);
                        }}
                        ignoreAction={() => {
                            closeMenu(key);
                            ignoreAction(film);
                        }}/>)}
                </ul>
            </div>
            {unknown > 0 && <SmallText className="shrink-0 mt-5 text-center">{t("unknownFile", {count: unknown})}</SmallText>}
            <Button className="w-full shrink-0 mt-5" onClick={count && !loading && !progress ? acceptAll : undefined}>
                {progress ? t("importing", progress) : loading ? t("searching") : t("acceptAll", {count})}
            </Button>
        </div>
    </ModalLayout>);
}

function MatchRow({film, media, suggestions, open, disabled, toggleAction, closeAction, chooseAction, ignoreAction}: {
    film: iLetterboxdNotFound,
    media: iLetterboxdSuggestion | null,
    suggestions?: iLetterboxdSuggestion[],
    open: boolean,
    disabled: boolean,
    toggleAction: () => void,
    closeAction: () => void,
    chooseAction: (media: iLetterboxdSuggestion | null) => void,
    ignoreAction: () => void
}) {
    const t = useTranslations("settings.letterboxd");
    // the dates are like 2026-12-24
    const lastLog = film.logs.toSorted().at(-1);
    const container = useRef<HTMLDivElement>(null);
    const title = useRef<HTMLSpanElement>(null);
    const [menuStyle, setMenuStyle] = useState<React.CSSProperties>();

    const toggle = () => {
        if (!open && title.current) {
            // the list goes up to leave enough space under the title
            const missing = title.current.getBoundingClientRect().bottom + MENU_HEIGHT + 2 * MENU_MARGIN - window.innerHeight;
            const list = title.current.closest("[data-match-list]");
            if (missing > 0 && list)
                list.scrollTop += Math.min(missing, title.current.getBoundingClientRect().top - list.getBoundingClientRect().top - ROW_TOP);
            setMenuStyle(getMenuStyle(title.current.getBoundingClientRect()));
        }
        toggleAction();
    };

    return (<li className={`${COLUMNS_CLASS} ${suggestions && !media ? "py-3" : "py-2"}`}>
        <div className="min-w-0">
            <FilmTitle title={film.name} year={film.year}/>
            <FilmStatus status={getNotFoundStatus(film)} date={lastLog} className="lg:hidden mt-1"/>
        </div>
        {suggestions ? <div ref={container} className="min-w-0">
            <button type="button" aria-expanded={open} disabled={disabled} className="group flex flex-col-reverse lg:flex-row lg:items-center gap-2 lg:gap-3 max-w-full text-left" onClick={toggle}>
                {media && <Backdrop media={media} disabled={disabled}/>}
                <span ref={title} className="flex items-center gap-2 min-w-0 max-w-full group-enabled:group-hover:text-accent">
                    {media ? <FilmTitle title={media.title} year={media.year}/> : <span className="truncate text-gray">{t("noMatch")}</span>}
                    <span className={`shrink-0 transition-transform ${open ? "-rotate-90" : "rotate-90"}`}><RightIcon size={10} color="current"/></span>
                </span>
            </button>
            {open && menuStyle && <MediaMenu film={film} media={media} suggestions={suggestions} container={container} style={menuStyle} chooseAction={chooseAction} closeAction={closeAction}/>}
        </div> : <div className={BACKDROP_CLASS}><div className="custom-loading rounded-media"/></div>}
        {/* the icon after the date, for all the icons to be aligned on the right */}
        <FilmStatus status={getNotFoundStatus(film)} date={lastLog} className="hidden lg:flex flex-row-reverse"/>
        <IconButton color="gray" title={t("ignore")} disabled={disabled} onClick={ignoreAction}><CrossIcon size={20} color="current"/></IconButton>
    </li>);
}

/** Under the title, or above it for the last films on a small screen. The list would cut the menu: it's placed on the screen instead. */
function getMenuStyle(title: DOMRect): React.CSSProperties {
    // without the scrollbar of the page
    const screenWidth = document.documentElement.clientWidth;
    const width = Math.min(MENU_WIDTH, screenWidth - 2 * MENU_MARGIN);
    const left = Math.max(MENU_MARGIN, Math.min(title.left, screenWidth - width - MENU_MARGIN));
    const below = window.innerHeight - title.bottom - 2 * MENU_MARGIN;
    const above = title.top - 2 * MENU_MARGIN;

    if (below >= Math.min(MENU_HEIGHT, above))
        return {width, left, top: title.bottom + MENU_MARGIN, maxHeight: Math.min(MENU_HEIGHT, below)};
    return {width, left, bottom: window.innerHeight - title.top + MENU_MARGIN, maxHeight: Math.min(MENU_HEIGHT, above)};
}

/** The other films that can be the one of Letterboxd, or any film with a search. */
function MediaMenu({film, media, suggestions, container, style, chooseAction, closeAction}: {
    film: iLetterboxdNotFound,
    media: iLetterboxdSuggestion | null,
    suggestions: iLetterboxdSuggestion[],
    container: React.RefObject<HTMLDivElement | null>,
    style: React.CSSProperties,
    chooseAction: (media: iLetterboxdSuggestion | null) => void,
    closeAction: () => void
}) {
    const t = useTranslations("settings.letterboxd");
    const tSearch = useTranslations("search");
    const inputRef = useRef<HTMLInputElement>(null);
    const [type, setType] = useState<tMedia>(media?.type ?? suggestions[0]?.type ?? "movies");
    const [query, setQuery] = useState("");
    const typeSuggestions = suggestions.filter((suggestion) => suggestion.type === type);
    const showSuggestions = !query.trim() && typeSuggestions.length > 0;
    const {data, isError} = useItems(type, query.trim() || film.name, 1, !showSuggestions);
    const medias: iLetterboxdSuggestion[] | undefined = showSuggestions ? typeSuggestions : isError ? [] : data?.results;

    useEffect(() => inputRef.current?.focus({preventScroll: true}), []);

    useEffect(() => {
        const top = container.current?.getBoundingClientRect().top;
        const closeOutside = (e: Event) => {
            if (!(e.target instanceof Node && container.current?.contains(e.target)))
                closeAction();
        };
        const closeOnScroll = (e: Event) => {
            // the menu doesn't follow the list. The scroll that made space for it ends after it's open
            if (e.target instanceof Element && e.target.contains(container.current) && container.current?.getBoundingClientRect().top !== top)
                closeAction();
        };
        const closeOnEscape = (e: KeyboardEvent) => {
            if (e.key === "Escape")
                closeAction();
        };

        document.addEventListener("click", closeOutside, true);
        document.addEventListener("keydown", closeOnEscape);
        window.addEventListener("scroll", closeOnScroll, true);
        return () => {
            document.removeEventListener("click", closeOutside, true);
            document.removeEventListener("keydown", closeOnEscape);
            window.removeEventListener("scroll", closeOnScroll, true);
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // the corners of the desktop on every screen: the ones of mobile can't be seen on the tags and the selected media
    return (<div className="fixed z-20 flex flex-col gap-3 p-3 bg-dwhite border rounded-media [--radius-media:0.375rem]" style={style}>
        <div className="relative flex items-center shrink-0">
            <input ref={inputRef} type="search" value={query} placeholder={tSearch(`${type}SearchPlaceholder`)} aria-label={tSearch(`${type}SearchPlaceholder`)}
                   className="w-full pr-10 text-3xl sm:text-4xl font-condensed uppercase border-b focus:border-b-2" onChange={(e) => setQuery(e.target.value.toLowerCase())}/>
            <CloseButton className="absolute right-0" onClickAction={closeAction}/>
        </div>
        <div className="flex gap-2 shrink-0">
            {MEDIA_TYPES.map((name) => <RadioButton key={name} selected={type === name} onClick={() => setType(name)}>{tSearch(name)}</RadioButton>)}
        </div>
        <ul className="min-h-0 overflow-y-auto divide-y divide-gray">
            {!medias && <li className="p-1"><div className={BACKDROP_CLASS}><div className="custom-loading rounded-media"/></div></li>}
            {medias?.map((result) => {
                const selected = media?.type === result.type && String(media.id) === String(result.id);
                // the corners of the background are the ones of the backdrop plus the padding between them
                return (<li key={`${result.type}-${result.id}`} className="py-1">
                    <button type="button" aria-pressed={selected} title={result.title} onClick={() => chooseAction(result)}
                            className={`flex items-center gap-3 w-full p-1 pr-2 text-left rounded-[calc(var(--radius-media)+--spacing(1))] ${selected ? "bg-dblack" : "hover:bg-dwhite-light"}`}>
                        <Backdrop media={result}/>
                        <div className="flex-1 min-w-0">
                            <TitleMedia media={result} tag="h3" tightTruncate={true} className={`text-3xl sm:text-4xl ${selected ? "text-dwhite!" : ""}`} expClassName="text-xs sm:text-base xl:text-base"/>
                        </div>
                    </button>
                </li>);
            })}
            {medias?.length === 0 && <li className="px-1 py-2 text-gray">{tSearch("noResults")}</li>}
            {media && <li><button type="button" className="w-full px-1 py-3 text-left text-gray hover:text-dblack" onClick={() => chooseAction(null)}>{t("skip")}</button></li>}
        </ul>
    </div>);
}
