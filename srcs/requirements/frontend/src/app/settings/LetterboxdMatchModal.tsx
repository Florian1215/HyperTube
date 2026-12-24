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
import HoverEffect from "@/components/ui/HoverEffect";
import LoadingImage from "@/components/ui/LoadingImage";
import {getLetterboxdSuggestions, getNotFoundKey, getNotFoundStatus, iLetterboxdChoice, iLetterboxdNotFound, iLetterboxdSuggestion,
    LETTERBOXD_SUGGESTIONS_SIZE} from "@/services/letterboxd.service";

// the status is under the title of Letterboxd on mobile
const COLUMNS_CLASS = "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_1.25rem] sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_4rem_1.25rem] gap-3 sm:gap-6 items-center";
const BACKDROP_CLASS = "relative w-24 sm:w-28 aspect-3/2 shrink-0";
const MENU_WIDTH = 448;
const MENU_HEIGHT = 440;
const MENU_MARGIN = 8;
// the space of a title from the top of the list, under the names of the columns
const ROW_TOP = 72;
// each film is several requests to TMDB
const PARALLEL_IMPORTS = 3;

/** Imported as it is on Letterboxd: logged, watched or in the watchlist, with its dates. */
function getChoice(film: iLetterboxdNotFound, media: iLetterboxdSuggestion): iLetterboxdChoice {
    const status = getNotFoundStatus(film);
    const dates: (string | null)[] = {log: film.logs, watched: [film.watched], watchlist: [film.watchlist]}[status];

    return {type: media.type, id: Number(media.id), status, dates: dates.filter((date): date is string => !!date)};
}

/** The films that the import didn't find, next to the closest ones of HyperTube: each one can be changed, then all are imported. */
export default function LetterboxdMatchModal({films, chooseAction, ignoreAction, endAction, closeAction}: {
    films: iLetterboxdNotFound[],
    chooseAction: (film: iLetterboxdNotFound, choice: iLetterboxdChoice) => Promise<unknown>,
    ignoreAction: (film: iLetterboxdNotFound) => void,
    endAction: (failed: number) => void,
    closeAction: () => void
}) {
    const t = useTranslations("settings.letterboxd");
    const locale = useLocale();
    const [searchedFilms] = useState(films);
    const [suggestions, setSuggestions] = useState<Record<string, iLetterboxdSuggestion[]>>({});
    // null: not imported
    const [changes, setChanges] = useState<Record<string, iLetterboxdSuggestion | null>>({});
    const [openKey, setOpenKey] = useState<string | null>(null);
    const [imported, setImported] = useState<string[]>([]);
    const [progress, setProgress] = useState<{done: number, total: number} | null>(null);
    const closed = useRef(false);

    useEffect(() => {
        const controller = new AbortController();
        const search = async () => {
            for (let i = 0; i < searchedFilms.length && !controller.signal.aborted; i += LETTERBOXD_SUGGESTIONS_SIZE) {
                const page = searchedFilms.slice(i, i + LETTERBOXD_SUGGESTIONS_SIZE);
                // the user can still search the films of a request that failed
                const results = await getLetterboxdSuggestions(locale, page, controller.signal).catch(() => []);
                if (!controller.signal.aborted)
                    setSuggestions((prev) => ({...prev, ...Object.fromEntries(page.map((film, j) => [getNotFoundKey(film), results[j] ?? []]))}));
            }
        };

        closed.current = false;
        void search();
        return () => {
            closed.current = true;
            controller.abort();
        };
    }, [searchedFilms, locale]);

    const rows = films.map((film) => {
        const key = getNotFoundKey(film);
        return {film, key, media: key in changes ? changes[key] : suggestions[key]?.[0] ?? null};
    }).filter(({key}) => !imported.includes(key));
    const loading = rows.some(({key}) => !suggestions[key]);
    const count = rows.filter(({media}) => media).length;

    const acceptAll = async () => {
        const queue = rows.flatMap(({film, key, media}) => media ? [{film, key, choice: getChoice(film, media)}] : []);
        const total = queue.length;
        let failed = 0;

        const importNext = async () => {
            // closing the popup stops here: the films left stay in the list
            for (let next = queue.shift(); next && !closed.current; next = queue.shift()) {
                const {film, key, choice} = next;
                try {
                    await chooseAction(film, choice);
                    setImported((prev) => [...prev, key]);
                } catch {
                    failed++;
                }
                setProgress((prev) => prev && {...prev, done: prev.done + 1});
            }
        };

        setProgress({done: 0, total});
        await Promise.all(Array.from({length: PARALLEL_IMPORTS}, importNext));
        setProgress(null);
        endAction(failed);
    };

    // the menu open can already be the one of another film
    const closeMenu = (key: string) => setOpenKey((current) => current === key ? null : current);

    // Escape and a click outside only close the menu when it's open
    return (<ModalLayout title={t("notFound", {count: rows.length})} onCloseAction={openKey ? undefined : closeAction} addMaxWTitle={false}>
        <div className="flex flex-col w-full sm:w-[min(60rem,85vw)] max-h-[75dvh]">
            <div data-match-list className="flex-1 min-h-0 pr-3 overflow-y-auto">
                <div className={`${COLUMNS_CLASS} sticky top-0 z-10 pb-2 bg-dwhite text-xs text-gray`}>
                    <span>Letterboxd</span>
                    <span>HyperTube</span>
                </div>
                <ul className="divide-y divide-gray/30 text-sm">
                    {rows.map(({film, key, media}) => <MatchRow key={key} film={film} media={media} suggestions={suggestions[key]} open={openKey === key} disabled={!!progress}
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
            <Button className="w-full shrink-0 mt-5" onClick={count && !loading && !progress ? () => void acceptAll() : undefined}>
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
    const status = t(`status.${getNotFoundStatus(film)}`);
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

    return (<li className={`${COLUMNS_CLASS} py-2`}>
        <div className="min-w-0">
            <FilmTitle title={film.name} year={film.year}/>
            <span className="sm:hidden text-xs text-gray">{status}</span>
        </div>
        {suggestions ? <div ref={container} className="min-w-0">
            <button type="button" aria-expanded={open} disabled={disabled} className="group flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 max-w-full text-left" onClick={toggle}>
                <Backdrop media={media} disabled={disabled}/>
                <span ref={title} className="flex items-center gap-2 min-w-0 max-w-full group-enabled:group-hover:text-accent">
                    {media ? <FilmTitle title={media.title} year={media.year}/> : <span className="truncate text-gray">{t("noMatch")}</span>}
                    <span className={`shrink-0 transition-transform ${open ? "-rotate-90" : "rotate-90"}`}><RightIcon size={10} color="current"/></span>
                </span>
            </button>
            {open && menuStyle && <MediaMenu film={film} media={media} suggestions={suggestions} container={container} style={menuStyle} chooseAction={chooseAction} closeAction={closeAction}/>}
        </div> : <div className={BACKDROP_CLASS}><div className="custom-loading rounded-media"/></div>}
        <span className="hidden sm:block text-xs text-gray text-right">{status}</span>
        <IconButton color="gray" title={t("ignore")} disabled={disabled} onClick={ignoreAction}><CrossIcon size={20} color="current"/></IconButton>
    </li>);
}

/** Under the title, or above it for the last films on a small screen. The list would cut the menu: it's placed on the screen instead. */
function getMenuStyle(title: DOMRect): React.CSSProperties {
    const width = Math.min(MENU_WIDTH, window.innerWidth - 2 * MENU_MARGIN);
    const left = Math.max(MENU_MARGIN, Math.min(title.left, window.innerWidth - width - MENU_MARGIN));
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

    return (<div className="fixed z-20 flex flex-col gap-3 p-3 bg-dwhite border rounded-media" style={style}>
        <div className="relative flex items-center shrink-0">
            <input ref={inputRef} type="search" value={query} placeholder={tSearch(`${type}SearchPlaceholder`)} aria-label={tSearch(`${type}SearchPlaceholder`)}
                   className="w-full pr-10 text-3xl sm:text-4xl font-condensed uppercase border-b focus:border-b-2" onChange={(e) => setQuery(e.target.value.toLowerCase())}/>
            <CloseButton className="absolute right-0" onClickAction={closeAction}/>
        </div>
        <div className="flex gap-2 shrink-0">
            {MEDIA_TYPES.map((name) => <RadioButton key={name} selected={type === name} onClick={() => setType(name)}>{tSearch(name)}</RadioButton>)}
        </div>
        <ul className="min-h-0 overflow-y-auto">
            {!medias && <li className="p-1"><div className={BACKDROP_CLASS}><div className="custom-loading rounded-media"/></div></li>}
            {medias?.map((result) => {
                const selected = media?.type === result.type && String(media.id) === String(result.id);
                return (<li key={`${result.type}-${result.id}`}>
                    <button type="button" aria-pressed={selected} onClick={() => chooseAction(result)}
                            className={`flex items-center gap-3 w-full p-1 pr-2 text-left rounded-media ${selected ? "bg-dblack text-dwhite" : "hover:bg-dwhite-light"}`}>
                        <Backdrop media={result}/>
                        <span className="flex-1 min-w-0"><FilmTitle title={result.title} year={result.year}/></span>
                    </button>
                </li>);
            })}
            {medias?.length === 0 && <li className="p-1 text-gray">{tSearch("noResults")}</li>}
            {media && <li><button type="button" className="w-full p-2 text-left text-gray hover:text-dblack" onClick={() => chooseAction(null)}>{t("skip")}</button></li>}
        </ul>
    </div>);
}

/** The same on Letterboxd and on HyperTube: the year stays visible after a long title. */
function FilmTitle({title, year}: {title: string, year: string}) {
    return (<span className="flex items-baseline gap-1.5 min-w-0" title={title}>
        <span className="truncate font-semibold">{title}</span>
        {year && <span className="shrink-0 font-light text-gray">{year}</span>}
    </span>);
}

/** Same look and hover effect as the backdrops of the other lists. */
function Backdrop({media, disabled}: {media: iLetterboxdSuggestion | null, disabled?: boolean}) {
    return (<div className={BACKDROP_CLASS}>
        <HoverEffect className="absolute inset-0" innerClassName="overflow-hidden border rounded-media" disabled={disabled}>
            {media?.backdrop_url ?
                <LoadingImage key={media.backdrop_url} className="size-full object-cover" src={media.backdrop_url} alt="" width={300} height={169}/> :
                <div className="size-full bg-gray"/>}
            <div className="custom-noise opacity-30"/>
        </HoverEffect>
    </div>);
}
