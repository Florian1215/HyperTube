"use client";

// Temporary: to delete once the import is done, see api/django/users/serializd.py. In French only, just the admin sees it.
import React, {useEffect, useRef, useState} from "react";
import {useLocale} from "next-intl";
import {useQueryClient} from "@tanstack/react-query";
import useApiMutation from "@/hooks/useApiMutation";
import useApiQuery from "@/hooks/useApiQuery";
import useNotification from "@/contexts/NotificationContext";
import apiClient from "@/services/apiClient";
import Button from "@/components/ui/Button/Button";
import SmallText from "@/components/ui/SmallText";
import {iUser} from "@/types/user";
import hasPerm from "@/utils/hasPerm";

interface iSerializdImport {
    status: "idle" | "importing" | "done" | "error"
    done?: number
    total?: number
    views?: number
    watchlist?: number
    problems?: string[]
}

const SERIALIZD_KEY = "serializd";
const SERIALIZD_URL = "users/serializd/import/";
const REFRESH_DELAY = 2000;
const TEXT_CLASS = "text-[0.6875rem]! sm:text-xs!";
const FILES = ["episode_logs.json", "watched.json", "diary.json", "watchlist.json"];
// the export also has the descriptions and the pictures: without them, it's far below the size limit of the server
const FIELDS = new Set(["showId", "showName", "seasonId", "seasonNumber", "episodeNumber", "episodeLog", "dateAdded", "backdate", "isRewatch",
    "isLog", "showSeasons", "id", "seasonIds"]);

async function readFile(file: File) {
    const items: unknown = JSON.parse(await file.text());
    const light = JSON.stringify(items, (key, value: unknown) => !key || /^\d+$/.test(key) || FIELDS.has(key) ? value : undefined);
    return new File([light], file.name, {type: "application/json"});
}

export default function SerializdSection({user}: {user: iUser}) {
    const isAdmin = hasPerm(user, "admin");
    const {data} = useApiQuery([SERIALIZD_KEY, user.id], (locale, signal) => apiClient<iSerializdImport>(SERIALIZD_URL, locale, {signal}),
        isAdmin, 0, (current) => current?.status === "importing" && REFRESH_DELAY);
    const {execute} = useApiMutation();
    const {addNotification} = useNotification();
    const queryClient = useQueryClient();
    const locale = useLocale();
    const [sending, setSending] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);
    const wasImporting = useRef(false);
    const importing = data?.status === "importing";
    const {done = 0, total = 0, views = 0, watchlist = 0, problems = []} = data ?? {};

    useEffect(() => {
        // episodes were added to the history: every other page is outdated
        if (wasImporting.current && !importing)
            void queryClient.invalidateQueries({predicate: (query) => query.queryKey[0] !== SERIALIZD_KEY});
        wasImporting.current = importing;
    }, [importing, queryClient]);

    const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files ?? []).filter((file) => FILES.includes(file.name));

        e.target.value = "";
        if (!files.length)
            return addNotification(`Choisis les fichiers ${FILES.join(", ")}`, "error");
        setSending(true);
        try {
            const body = new FormData();
            (await Promise.all(files.map(readFile))).forEach((file) => body.append("file", file));
            const res = await execute((locale) => apiClient<iSerializdImport>(SERIALIZD_URL, locale, {method: "POST", body}));
            if (res)
                queryClient.setQueryData([SERIALIZD_KEY, user.id, locale], res);
        } catch {
            addNotification("Un des fichiers n’est pas un JSON valide", "error");
        }
        setSending(false);
    };

    if (!isAdmin || !data)
        return null;
    return (<div className="flex flex-col gap-3 items-center w-full">
        <p className="uppercase font-bold">Serializd</p>
        <input ref={fileRef} type="file" accept=".json" multiple className="hidden" onChange={(e) => void upload(e)}/>
        <Button className="w-full" onClick={importing || sending ? undefined : () => fileRef.current?.click()}>
            {importing ? `Import en cours… ${done}/${total}` : sending ? "Envoi…" : "Importer depuis Serializd"}
        </Button>
        {importing && <div className="w-full h-1 bg-gray/30 rounded-full overflow-hidden">
            <div className="h-full bg-accent transition-[width] duration-500" style={{width: `${total ? (done / total) * 100 : 0}%`}}/>
        </div>}
        {data.status === "idle" && <SmallText className={TEXT_CLASS}>Sélectionne ensemble les fichiers {FILES.join(", ")}</SmallText>}
        {data.status === "error" && <SmallText className={`${TEXT_CLASS} text-red!`}>L’import s’est arrêté, relance-le : rien ne sera ajouté en double.</SmallText>}
        {data.status === "done" && <SmallText className={TEXT_CLASS}>
            Import terminé : {total} séries lues, {views} épisodes ajoutés, {watchlist} dans la watchlist
        </SmallText>}
        {!importing && problems.length > 0 && <ul className="w-full max-h-60 overflow-y-auto text-xs text-gray list-disc pl-4">
            {problems.map((problem) => <li key={problem}>{problem}</li>)}
        </ul>}
    </div>);
}
