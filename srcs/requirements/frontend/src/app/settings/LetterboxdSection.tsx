"use client";

import React, {useEffect, useRef, useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import {useQueryClient} from "@tanstack/react-query";
import useApiMutation from "@/hooks/useApiMutation";
import useNotification from "@/contexts/NotificationContext";
import Button from "@/components/ui/Button/Button";
import TextButton from "@/components/ui/Button/TextButton";
import SmallText from "@/components/ui/SmallText";
import Input from "@/components/ui/Input";
import IconButton from "@/components/ui/Button/IconButton";
import {BookmarkIcon, CrossIcon, EyeIcon, LetterboxdIcon, RightIcon} from "@/components/Icons";
import {iUser} from "@/types/user";
import LetterboxdMatchModal from "@/app/settings/LetterboxdMatchModal";
import {chooseLetterboxdMedia, connectLetterboxd, disconnectLetterboxd, getNotFoundStatus, iLetterboxdNotFound, ignoreLetterboxdFilm,
    getLetterboxdFilmUrl, getLetterboxdProfileUrl, iLetterboxd, iLetterboxdChoice, iLetterboxdFilm, importLetterboxd,
    LETTERBOXD_DIFFERENCES_KEY, LETTERBOXD_EXPORT_URL, LETTERBOXD_FILE_MAX_SIZE_MB, LETTERBOXD_KEY, setLetterboxdDifferenceDone,
    tLetterboxdDifference, useLetterboxd, useLetterboxdDifferences} from "@/services/letterboxd.service";

const IMPORT_REFRESH_DELAY = 2000;
// the first sync, right after the connection, is done in the background
const SYNC_REFRESH_DELAY = 5000;
const TEXT_CLASS = "text-[0.6875rem]! sm:text-xs!";

export default function LetterboxdSection({user}: {user: iUser}) {
    const {data: account, refetch} = useLetterboxd(user.id);
    const {execute} = useApiMutation();
    const queryClient = useQueryClient();
    const locale = useLocale();
    const [saving, setSaving] = useState(false);
    const importing = account?.status === "importing";
    const waiting = importing || (!!account?.username && !account.synced_at);
    const wasWaiting = useRef(false);

    useEffect(() => {
        if (waiting) {
            wasWaiting.current = true;
            const interval = setInterval(() => void refetch(), importing ? IMPORT_REFRESH_DELAY : SYNC_REFRESH_DELAY);
            return () => clearInterval(interval);
        }
        if (wasWaiting.current) {
            wasWaiting.current = false;
            // films were added to the history and to the watchlist: every other page is outdated
            void queryClient.invalidateQueries({predicate: (query) => query.queryKey[0] !== LETTERBOXD_KEY});
        }
    }, [waiting, importing, refetch, queryClient]);

    const run = async (request: (locale: string) => Promise<iLetterboxd>) => {
        if (saving)
            return;
        setSaving(true);
        const data = await execute(request);
        if (data) {
            queryClient.setQueryData([LETTERBOXD_KEY, user.id, locale], data);
            // the button to log a movie depends on the account
            void queryClient.invalidateQueries({queryKey: ["media"]});
            void queryClient.invalidateQueries({queryKey: [LETTERBOXD_DIFFERENCES_KEY]});
        }
        setSaving(false);
    };

    if (!account)
        return null;
    return (<div className="flex flex-col gap-3 items-center w-full">
        <p className="flex items-center gap-2 uppercase font-bold"><LetterboxdIcon/>Letterboxd</p>
        {account.username ?
            <Connected user={user} account={account} saving={saving} runAction={run}/> :
            <Connect saving={saving} connectAction={(username) => void run((locale) => connectLetterboxd(locale, username))}/>}
    </div>);
}

function Connect({saving, connectAction}: {saving: boolean, connectAction: (username: string) => void}) {
    const t = useTranslations("settings.letterboxd");
    const [open, setOpen] = useState(false);
    const [values, setValues] = useState([""]);
    const username = values[0].trim();
    const connect = () => connectAction(username);

    if (!open)
        return <Button className="w-full" onClick={() => setOpen(true)}>{t("connect")}</Button>;
    return (<div className="flex flex-col gap-3 w-full mt-6">
        <Input id="letterboxd-name" type="text" placeholder={t("username")} value={values[0]} onChange={setValues} idx={0}
               ref={(input) => {
                   if (input && !values[0])
                       input.focus();
               }}
               onKeyDown={(e) => {
                   if (e.key === "Enter" && username)
                       connect();
               }}/>
        <Button className="w-full" onClick={username && !saving ? connect : undefined}>{t(saving ? "connecting" : "connect")}</Button>
    </div>);
}

function Connected({user, account, saving, runAction}: {user: iUser, account: iLetterboxd, saving: boolean, runAction: (request: (locale: string) => Promise<iLetterboxd>) => Promise<void>}) {
    const t = useTranslations("settings.letterboxd");
    const {addNotification} = useNotification();
    const fileRef = useRef<HTMLInputElement>(null);
    const importing = account.status === "importing";
    const {done = 0, total = 0, not_found: notFound = [], watched_count: watchedCount = 0, series_count: seriesCount = 0,
        watchlist_count: watchlistCount = 0} = account;
    const imported = account.imported && !importing;
    const openFiles = () => !saving && fileRef.current?.click();

    const upload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? []);

        e.target.value = "";
        if (!files.length)
            return;
        if (files.reduce((size, file) => size + file.size, 0) > LETTERBOXD_FILE_MAX_SIZE_MB * 1024 * 1024)
            return addNotification(t("tooLarge", {max: LETTERBOXD_FILE_MAX_SIZE_MB}), "error");
        void runAction((locale) => importLetterboxd(locale, files));
    };

    return (<>
        <p className="text-sm">{t.rich("connected", {
            username: account.username ?? "",
            link: (chunks) => <a className="font-semibold hover:text-accent" href={getLetterboxdProfileUrl(account.username ?? "")} target="_blank" rel="noopener noreferrer">{chunks}</a>,
        })}</p>
        <input ref={fileRef} type="file" accept=".zip,.csv" multiple className="hidden" onChange={upload}/>
        {imported ? <div className="flex justify-center gap-8 w-full mt-3">
            <Count label={t("watchedCount", {count: watchedCount})} count={watchedCount}/>
            {seriesCount > 0 && <Count label={t("seriesCount", {count: seriesCount})} count={seriesCount}/>}
            <Count label={t("watchlistCount")} count={watchlistCount}/>
        </div> : <Button className="w-full mt-3" onClick={importing ? undefined : openFiles}>
            {importing ? t("importing", {done, total}) : t("import")}
        </Button>}
        {importing && <div className="w-full h-1 bg-gray/30 rounded-full overflow-hidden">
            <div className="h-full bg-accent transition-[width] duration-500" style={{width: `${total ? (done / total) * 100 : 0}%`}}/>
        </div>}
        {account.status === "error" && <SmallText className={`${TEXT_CLASS} text-red!`}>{t("importError")}</SmallText>}
        {account.status === "idle" && account.imported_at && !imported && <SmallText className={TEXT_CLASS}>{t("imported", {count: total - notFound.length})}</SmallText>}
        {/* on one line, wider than the column: it only wraps on mobile */}
        {!importing && <SmallText className={`${TEXT_CLASS} sm:whitespace-nowrap`}>{t.rich("importDescription", {
            link: (chunks) => <a className="underline hover:text-dblack" href={LETTERBOXD_EXPORT_URL} target="_blank" rel="noopener noreferrer">{chunks}</a>,
            // the button is hidden after the import: a new export is sent from here
            import: (chunks) => imported ? <button type="button" className="italic underline hover:text-dblack" onClick={openFiles}>{chunks}</button> : chunks,
        })}</SmallText>}
        {!importing && <NotFound user={user} films={notFound}/>}
        {!importing && <Differences user={user}/>}
        <TextButton className="mt-2 text-red hover:text-red-hover" onClick={() => void runAction(disconnectLetterboxd)}>{t("disconnect")}</TextButton>
    </>);
}

function Count({label, count}: {label: string, count: number}) {
    const locale = useLocale();

    return (<p className="flex flex-col items-center text-xs text-gray">
        <span className="text-2xl font-bold text-dblack">{count.toLocaleString(locale)}</span>{label}
    </p>);
}

/** The movies watched or in the watchlist here, but not on Letterboxd: each one opens its page there. */
function Differences({user}: {user: iUser}) {
    const t = useTranslations("settings.letterboxd");
    const {data: differences} = useLetterboxdDifferences(user.id);
    const {execute} = useApiMutation();
    const queryClient = useQueryClient();
    const locale = useLocale();
    const rows: {film: iLetterboxdFilm, type: tLetterboxdDifference}[] = [
        ...(differences?.to_log ?? []).map((film) => ({film, type: "log" as const})),
        ...(differences?.to_watchlist ?? []).map((film) => ({film, type: "watchlist" as const})),
    ];

    const setDone = async (film: iLetterboxdFilm, type: tLetterboxdDifference) => {
        const data = await execute((locale) => setLetterboxdDifferenceDone(locale, film.id, type));
        if (data)
            queryClient.setQueryData([LETTERBOXD_DIFFERENCES_KEY, user.id, locale], data);
    };

    if (!rows.length)
        return null;
    return (<FilmList title={t("differences", {count: rows.length})}>
        {rows.map(({film, type}) => <li key={`${type}-${film.id}`} className="flex items-center">
            <a className={ROW_CLASS} title={film.title} href={getLetterboxdFilmUrl(film.id)} target="_blank" rel="noopener noreferrer">
                <span className="truncate font-semibold group-hover:text-accent">{film.title}</span>
                <span className="shrink-0 text-xs text-gray">{t(type === "log" ? "notLogged" : "notInWatchlist")}</span>
            </a>
            <IconButton color="gray" className="shrink-0 pl-3 py-2" title={t(type === "log" ? "setLogged" : "setInWatchlist")} onClick={() => void setDone(film, type)}>
                {type === "log" ? <EyeIcon size={20} color="current"/> : <BookmarkIcon size={20} color="current"/>}
            </IconButton>
        </li>)}
    </FilmList>);
}

const ROW_CLASS = "group flex flex-1 items-center justify-between gap-3 min-w-0 py-2.5 text-left";

/** A title that opens the list of films under it. */
function FilmList({title, children}: {title: string, children: React.ReactNode}) {
    const [open, setOpen] = useState(false);

    return (<div className="flex flex-col items-center gap-3 w-full mt-2">
        <button type="button" aria-expanded={open} className="flex items-center gap-2 text-sm font-semibold hover:text-accent" onClick={() => setOpen(!open)}>
            {title}
            <span className={`transition-transform duration-200 ${open ? "rotate-90" : ""}`}><RightIcon size={10} color="current"/></span>
        </button>
        {open && <ul className="w-full max-h-72 overflow-y-auto divide-y divide-gray/30 text-sm">{children}</ul>}
    </div>);
}

/** The films that the import didn't find: a click on one to search it, the cross to ignore it. */
function NotFound({user, films}: {user: iUser, films: iLetterboxdNotFound[]}) {
    const t = useTranslations("settings.letterboxd");
    const [selected, setSelected] = useState<iLetterboxdNotFound | null>(null);
    const {execute} = useApiMutation();
    const queryClient = useQueryClient();
    const locale = useLocale();

    const update = async (request: (locale: string) => Promise<iLetterboxd>) => {
        const data = await execute(request);
        if (data)
            queryClient.setQueryData([LETTERBOXD_KEY, user.id, locale], data);
        return !!data;
    };
    const choose = async (film: iLetterboxdNotFound, choice: iLetterboxdChoice) => {
        const saved = await update((locale) => chooseLetterboxdMedia(locale, film, choice));
        if (saved)
            // added to the history or to the watchlist: every other page is outdated
            void queryClient.invalidateQueries({predicate: (query) => query.queryKey[0] !== LETTERBOXD_KEY});
        return saved;
    };

    if (!films.length)
        return null;
    return (<>
        <FilmList title={t("notFound", {count: films.length})}>
            {films.map((film) => <li key={`${film.name}-${film.year}`} className="flex items-center">
                <button type="button" className={ROW_CLASS} title={film.name} onClick={() => setSelected(film)}>
                    <span className="truncate font-semibold group-hover:text-accent">{film.name} {film.year && <span className="font-light text-gray">{film.year}</span>}</span>
                    <span className="shrink-0 text-xs text-gray">{t(`status.${getNotFoundStatus(film)}`)}</span>
                </button>
                <IconButton color="gray" className="shrink-0 pl-3 py-2" title={t("ignore")} onClick={() => void update((locale) => ignoreLetterboxdFilm(locale, film))}><CrossIcon size={20} color="current"/></IconButton>
            </li>)}
        </FilmList>
        {selected && <LetterboxdMatchModal film={selected} saveAction={(choice) => choose(selected, choice)} closeAction={() => setSelected(null)}/>}
    </>);
}
