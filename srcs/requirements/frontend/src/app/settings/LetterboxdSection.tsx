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
import {LetterboxdIcon, WarningIcon} from "@/components/Icons";
import {iUser} from "@/types/user";
import LetterboxdDifferencesModal from "@/app/settings/LetterboxdDifferencesModal";
import LetterboxdMatchModal from "@/app/settings/LetterboxdMatchModal";
import {chooseLetterboxdMedia, connectLetterboxd, disconnectLetterboxd, iLetterboxdAccepted, iLetterboxdNotFound, ignoreLetterboxdFilm,
    getLetterboxdProfileUrl, getNotFoundStatus, iLetterboxd, importLetterboxd,
    LETTERBOXD_DIFFERENCES_KEY, LETTERBOXD_EXPORT_URL, LETTERBOXD_FILE_MAX_SIZE_MB, LETTERBOXD_KEY,
    useLetterboxd, useLetterboxdDifferences} from "@/services/letterboxd.service";

const IMPORT_REFRESH_DELAY = 2000;
// the first sync, right after the connection, is done in the background
const SYNC_REFRESH_DELAY = 5000;
// each film is several requests to TMDB
const PARALLEL_IMPORTS = 3;
// the first films say too little about the speed
const MIN_ESTIMATE_FILMS = 10;
const TEXT_CLASS = "text-[0.6875rem]! sm:text-xs!";

export default function LetterboxdSection({user}: {user: iUser}) {
    const {data: account, refetch, dataUpdatedAt} = useLetterboxd(user.id);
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
            <Connected user={user} account={account} updatedAt={dataUpdatedAt} saving={saving} runAction={run}/> :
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

function Connected({user, account, updatedAt, saving, runAction}: {user: iUser, account: iLetterboxd, updatedAt: number, saving: boolean, runAction: (request: (locale: string) => Promise<iLetterboxd>) => Promise<void>}) {
    const t = useTranslations("settings.letterboxd");
    const {addNotification} = useNotification();
    const fileRef = useRef<HTMLInputElement>(null);
    const importing = account.status === "importing";
    const {done = 0, total = 0, not_found: notFound = [], watched_count: watchedCount = 0, series_count: seriesCount = 0,
        watchlist_count: watchlistCount = 0} = account;
    const imported = account.imported && !importing;
    const importAgain = account.status === "error" || account.opinions_missing || notFound.some((film) => !getNotFoundStatus(film));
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
        {/* the margins make the space under the username look the same as the one above it */}
        {imported && <div className="flex justify-center gap-8 w-full -mt-1">
            <Count label={t("watchedCount", {count: watchedCount})} count={watchedCount}/>
            {seriesCount > 0 && <Count label={t("seriesCount", {count: seriesCount})} count={seriesCount}/>}
            <Count label={t("watchlistCount")} count={watchlistCount}/>
        </div>}
        {/* after the import, only when it has to be done again */}
        {(!imported || importAgain) && <>
            {imported && account.opinions_missing && <SmallText className={`${TEXT_CLASS} text-center`}>{t("opinionsMissing")}</SmallText>}
            {/* on one line, wider than the column: it only wraps on mobile */}
            {!importing && <SmallText className={`${TEXT_CLASS} sm:whitespace-nowrap`}>{t.rich("importDescription", {
                link: (chunks) => <a className="underline hover:text-dblack" href={LETTERBOXD_EXPORT_URL} target="_blank" rel="noopener noreferrer">{chunks}</a>,
            })}</SmallText>}
            <Button className="w-full mt-1" onClick={importing ? undefined : openFiles}>
                {importing ? t("importing", {done, total}) : t("import")}
            </Button>
        </>}
        {importing && <ImportProgress done={done} total={total} updatedAt={updatedAt}/>}
        {account.status === "error" && <SmallText className={`${TEXT_CLASS} text-red!`}>{t("importError")}</SmallText>}
        {account.status === "idle" && account.imported_at && !imported && <SmallText className={TEXT_CLASS}>{t("imported", {count: total - notFound.length})}</SmallText>}
        {!importing && <NotFound user={user} films={notFound}/>}
        {!importing && <Differences user={user}/>}
        <TextButton className="mt-2 text-red hover:text-red-hover" onClick={() => void runAction(disconnectLetterboxd)}>{t("disconnect")}</TextButton>
    </>);
}

/** The time left is estimated from the speed since the page was opened. updatedAt: when done was read. */
function ImportProgress({done, total, updatedAt}: {done: number, total: number, updatedAt: number}) {
    const t = useTranslations("settings.letterboxd");
    const [start] = useState({done, updatedAt});
    const imported = done - start.done;
    const minutes = Math.max(1, Math.ceil((updatedAt - start.updatedAt) / imported * (total - done) / 60000));

    return (<>
        <div className="w-full h-1 bg-gray/30 rounded-full overflow-hidden">
            <div className="h-full bg-accent transition-[width] duration-500" style={{width: `${total ? (done / total) * 100 : 0}%`}}/>
        </div>
        <SmallText className={`${TEXT_CLASS} sm:whitespace-nowrap`}>
            {imported >= MIN_ESTIMATE_FILMS && <span className="block">{t("timeLeft", {minutes})}</span>}
            {t("importInBackground")}
        </SmallText>
    </>);
}

function Count({label, count}: {label: string, count: number}) {
    const locale = useLocale();

    return (<p className="flex flex-col items-center text-xs text-gray">
        <span className="text-2xl font-bold text-dblack">{count.toLocaleString(locale)}</span>{label}
    </p>);
}

/** The movies watched or in the watchlist here, but not on Letterboxd, to add there from a popup. */
function Differences({user}: {user: iUser}) {
    const t = useTranslations("settings.letterboxd");
    const {data: differences} = useLetterboxdDifferences(user.id);
    const [open, setOpen] = useState(false);
    const count = differences ? differences.to_log.length + differences.to_watchlist.length : 0;

    if (!differences || !count)
        return null;
    return (<>
        <PopupLink onClick={() => setOpen(true)}>{t("differencesWarning", {count})}</PopupLink>
        {open && <LetterboxdDifferencesModal user={user} differences={differences} closeAction={() => setOpen(false)}/>}
    </>);
}

/** A warning that opens a popup. */
function PopupLink({children, onClick}: {children: string, onClick: () => void}) {
    return (<button type="button" className="flex items-center gap-2 mt-2 text-sm font-semibold hover:text-accent" onClick={onClick}>
        <WarningIcon/>
        {children}
    </button>);
}

/** The films that the import didn't find, to correct in a popup. */
function NotFound({user, films}: {user: iUser, films: iLetterboxdNotFound[]}) {
    const t = useTranslations("settings.letterboxd");
    const [open, setOpen] = useState(false);
    const [importing, setImporting] = useState<{films: iLetterboxdNotFound[], done: number, total: number} | null>(null);
    const {execute} = useApiMutation();
    const {addNotification} = useNotification();
    const queryClient = useQueryClient();
    const locale = useLocale();

    const ignore = async (film: iLetterboxdNotFound) => {
        const data = await execute((locale) => ignoreLetterboxdFilm(locale, film));
        if (data)
            queryClient.setQueryData([LETTERBOXD_KEY, user.id, locale], data);
    };
    const accept = async (accepted: iLetterboxdAccepted[]) => {
        const toImport = accepted.filter(({choice}) => choice);
        const queue = [...toImport, ...accepted.filter(({choice}) => !choice)];
        let failed = 0;

        const importNext = async () => {
            for (let next = queue.shift(); next; next = queue.shift()) {
                const {film, choice, ignored} = next;
                try {
                    await (choice ? chooseLetterboxdMedia(locale, film, choice) : ignoreLetterboxdFilm(locale, film, ignored));
                } catch {
                    // it stays in the list
                    if (choice)
                        failed++;
                }
                if (choice)
                    setImporting((prev) => prev && {...prev, done: prev.done + 1});
            }
        };

        // the popup keeps all its films until the end, and the import goes on when it's closed
        setImporting({films, done: 0, total: toImport.length});
        await Promise.all(Array.from({length: PARALLEL_IMPORTS}, importNext));
        await queryClient.invalidateQueries({queryKey: [LETTERBOXD_KEY]});
        setOpen(false);
        setImporting(null);
        // films were added to the history and to the watchlist: every other page is outdated
        void queryClient.invalidateQueries({predicate: (query) => query.queryKey[0] !== LETTERBOXD_KEY});
        if (failed)
            addNotification(t("acceptFailed", {count: failed}), "error");
    };

    if (!films.length && !importing)
        return null;
    return (<>
        {importing ? <p className="mt-2 text-sm font-semibold">{t("importing", {done: importing.done, total: importing.total})}</p> :
            <PopupLink onClick={() => setOpen(true)}>{t("notFoundWarning", {count: films.length})}</PopupLink>}
        {open && <LetterboxdMatchModal films={importing?.films ?? films} progress={importing} acceptAction={(accepted) => void accept(accepted)}
                                       ignoreAction={(film) => void ignore(film)} closeAction={() => setOpen(false)}/>}
    </>);
}
