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
import {iUser} from "@/types/user";
import {connectLetterboxd, disconnectLetterboxd, getLetterboxdProfileUrl, iLetterboxd, importLetterboxd, LETTERBOXD_EXPORT_URL, LETTERBOXD_FILE_MAX_SIZE_MB,
    LETTERBOXD_KEY, useLetterboxd} from "@/services/letterboxd.service";

const IMPORT_REFRESH_DELAY = 2000;
// the first sync, right after the connection, is done in the background
const SYNC_REFRESH_DELAY = 5000;
const TEXT_CLASS = "text-[0.6875rem]! sm:text-xs!";

export default function LetterboxdSection({user}: {user: iUser}) {
    const t = useTranslations("settings.letterboxd");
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
        }
        setSaving(false);
    };

    if (!account)
        return null;
    return (<div className="flex flex-col gap-3 items-center w-full">
        <p className="uppercase font-bold">Letterboxd</p>
        {account.username ?
            <Connected account={account} saving={saving} runAction={run}/> :
            <Connect saving={saving} connectAction={(username) => void run((locale) => connectLetterboxd(locale, username))}/>}
        {!account.username && <SmallText className={TEXT_CLASS}>{t("description")}</SmallText>}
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

function Connected({account, saving, runAction}: {account: iLetterboxd, saving: boolean, runAction: (request: (locale: string) => Promise<iLetterboxd>) => Promise<void>}) {
    const t = useTranslations("settings.letterboxd");
    const {addNotification} = useNotification();
    const fileRef = useRef<HTMLInputElement>(null);
    const importing = account.status === "importing";
    const {done = 0, total = 0, not_found: notFound = []} = account;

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
        <SmallText className={TEXT_CLASS}>{t("syncDescription")}</SmallText>
        <input ref={fileRef} type="file" accept=".zip,.csv" multiple className="hidden" onChange={upload}/>
        <Button className="w-full mt-3" onClick={importing || saving ? undefined : () => fileRef.current?.click()}>
            {importing ? t("importing", {done, total}) : t("import")}
        </Button>
        {importing && <div className="w-full h-1 bg-gray/30 rounded-full overflow-hidden">
            <div className="h-full bg-accent transition-[width] duration-500" style={{width: `${total ? (done / total) * 100 : 0}%`}}/>
        </div>}
        {account.status === "error" && <SmallText className={`${TEXT_CLASS} text-red!`}>{t("importError")}</SmallText>}
        {account.status === "idle" && account.imported_at && <SmallText className={TEXT_CLASS}>{t("imported", {count: total - notFound.length})}</SmallText>}
        {!importing && <SmallText className={TEXT_CLASS}>{t.rich("importDescription", {
            link: (chunks) => <a className="underline hover:text-dblack" href={LETTERBOXD_EXPORT_URL} target="_blank" rel="noopener noreferrer">{chunks}</a>,
        })}</SmallText>}
        {!importing && notFound.length > 0 && <details className="w-full text-xs text-gray text-center">
            <summary className="cursor-pointer hover:text-dblack">{t("notFound", {count: notFound.length})}</summary>
            <ul className="mt-2 max-h-40 overflow-y-auto">{notFound.map((film, index) => <li key={index}>{film}</li>)}</ul>
        </details>}
        <TextButton className="mt-2 text-red hover:text-red-hover" onClick={() => void runAction(disconnectLetterboxd)}>{t("disconnect")}</TextButton>
    </>);
}
