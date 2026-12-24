import React, {useEffect, useRef, useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import {useQueryClient} from "@tanstack/react-query";
import {deleteSubtitle, getStreamUrl, updateSubtitleOffset, uploadSubtitle, useAdminImdbId, useAdminSubtitles} from "@/services/admin.service";
import useApiMutation from "@/hooks/useApiMutation";
import {iAdminDownload, iAdminSubtitle} from "@/types/admin";
import loadVTT, {iSub} from "@/utils/loadVTT";
import Button from "@/components/ui/Button/Button";
import CloseButton from "@/components/ui/Button/CloseButton";
import IconButton from "@/components/ui/Button/IconButton";
import {TrashIcon} from "@/components/Icons";
import SubtitlePreview from "@/components/admin/SubtitlePreview";
import {episodeCode} from "@/components/admin/AdminTable";

// every subtitle added by the admins is in French
const ADDED_LANGUAGE = "fr";
const SAVE_DELAY = 500;
// the subtitles of the video are written while it is converted
const RELOAD_DELAY = 15000;
const NO_SUBS: iSub[] = [];

function getLanguageName(language: string, locale: string) {
    try {
        const name = new Intl.DisplayNames([locale], {type: "language"}).of(language) ?? language;
        return name.charAt(0).toUpperCase() + name.slice(1);
    } catch {
        return language;
    }
}

function formatOffset(offset: number, locale: string) {
    return `${offset.toLocaleString(locale, {signDisplay: "exceptZero", minimumFractionDigits: 1, maximumFractionDigits: 3})} s`;
}

/** The French subtitles of the media. Not searched by TMDB id: a movie and a series can have the same one, and OpenSubtitles then opens the series. */
function getProviderUrl({media}: iAdminDownload, episode: string | null, imdbId?: string | null) {
    const query = encodeURIComponent(imdbId ? `imdb:${imdbId}` : `${media.title} ${episode ?? media.year}`);
    return `https://www.opensubtitles.com/fr/fr/search-all/q-${query}/hearing_impaired-include/machine_translated-/trusted_sources-`;
}

/** Plays an imported video to add subtitles to it and synchronize them: what is saved is what everyone gets. */
export default function SubtitleEditor({download, closeAction}: {download: iAdminDownload, closeAction: () => void}) {
    const t = useTranslations("adminPanel");
    const locale = useLocale();
    const queryClient = useQueryClient();
    const {execute} = useApiMutation();
    const containerRef = useRef<HTMLDivElement>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const saveTimeouts = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
    const [saving, setSaving] = useState(false);
    // undefined: not chosen yet, the first one is displayed; null: none
    const [chosen, setChosen] = useState<string | null>();
    const [loaded, setLoaded] = useState<{file: string, subs: iSub[]}>();
    // the offsets changed but not saved yet
    const [drafts, setDrafts] = useState<Record<string, number>>({});

    const episode = episodeCode(download.season_number, download.episode_number);
    const completed = download.status === "completed";
    const playable = completed || download.status === "transcoding";
    const {data: subtitles} = useAdminSubtitles(download.id, playable);
    const {data: imdb, isLoading: searchingImdb} = useAdminImdbId(download.id, episode === null);
    const selected = chosen === null ? undefined : (subtitles?.find(({file}) => file === chosen) ?? subtitles?.[0]);
    const file = selected?.file;
    const isAdded = selected?.is_added;
    const offset = selected ? drafts[selected.file] ?? selected.offset : 0;

    useEffect(() => {
        containerRef.current?.scrollIntoView({behavior: "smooth", block: "center"});
    }, []);

    useEffect(() => {
        if (!file)
            return;
        const controller = new AbortController();
        // raw: without the saved offset, the player applies the one being chosen
        const load = () => loadVTT(`${getStreamUrl(download.id, file)}?raw=1`, controller.signal).then((subs) => {
            if (!controller.signal.aborted)
                setLoaded({file, subs});
        }).catch(() => {});
        void load();
        const interval = isAdded || completed ? undefined : setInterval(load, RELOAD_DELAY);
        return () => {
            controller.abort();
            clearInterval(interval);
        };
    }, [download.id, file, isAdded, completed]);

    /** Every change returns the new list. */
    const save = async (request: () => Promise<iAdminSubtitle[]>) => {
        const saved = await execute(request);
        if (saved)
            queryClient.setQueriesData({queryKey: ["admin-subtitles", download.id]}, saved);
        return saved;
    };

    const handleUpload = async (newFile: File) => {
        setSaving(true);
        const saved = await save(() => uploadSubtitle(locale, download.id, newFile, ADDED_LANGUAGE));
        setSaving(false);
        // the last added one
        const added = saved?.filter((subtitle) => subtitle.is_added).at(-1);
        if (added)
            setChosen(added.file);
    };

    const handleDelete = async (deleted: string) => {
        clearTimeout(saveTimeouts.current[deleted]);
        setSaving(true);
        await save(() => deleteSubtitle(locale, download.id, deleted));
        setSaving(false);
    };

    /** Displayed right away, then saved for everyone after the last click, even if the editor is closed meanwhile. */
    const moveSubtitle = (delay: number) => {
        if (!file)
            return;
        const newOffset = offset + delay;
        setDrafts((prev) => ({...prev, [file]: newOffset}));
        clearTimeout(saveTimeouts.current[file]);
        saveTimeouts.current[file] = setTimeout(async () => {
            await save(() => updateSubtitleOffset(locale, download.id, file, newOffset));
            // after an error too: the saved offset is displayed again. Kept if it was changed meanwhile
            setDrafts((prev) => prev[file] === newOffset ? Object.fromEntries(Object.entries(prev).filter(([key]) => key !== file)) : prev);
        }, SAVE_DELAY);
    };

    const getLabel = (subtitle: iAdminSubtitle, index: number) => {
        const details = [subtitle.title, subtitle.forced && t("forcedSubtitle"), subtitle.is_added && t("addedSubtitle")].filter(Boolean).join(", ");
        const label = subtitle.language ? getLanguageName(subtitle.language, locale) : `${t("track")} ${index + 1}`;
        return details ? `${label} (${details})` : label;
    };

    return (<div ref={containerRef} className="flex flex-col gap-4 p-4 border rounded-media bg-dwhite-light/40">
        <div className="flex items-center justify-between gap-4">
            <p className="font-semibold uppercase truncate">{download.media.title}{episode && <span className="font-light ml-2">{episode}</span>}</p>
            <CloseButton size={24} color="dblack" onClickAction={closeAction}/>
        </div>
        <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
            {playable ?
                <SubtitlePreview src={getStreamUrl(download.id, "stream.m3u8")} subs={loaded && loaded.file === file ? loaded.subs : NO_SUBS} offset={offset}
                                 moveSubtitleAction={selected && moveSubtitle}/> :
                <div className="flex items-center justify-center w-full aspect-video p-6 text-center bg-black text-white rounded-media">
                    {t(download.status === "error" ? "importFailed" : "waitingVideo")}
                </div>}

            <div className="flex flex-col gap-6 min-w-0">
                <div className="flex flex-col gap-2">
                    <p className="font-condensed uppercase tracking-wide text-lg">{t("subtitles")}</p>
                    {playable && subtitles?.length === 0 && <p className="text-sm text-gray">{t("noSubtitles")}</p>}
                    {!!subtitles?.length && <div className="flex flex-col max-h-48 overflow-y-auto">
                        <SubtitleChoice name={download.id} checked={!selected} onChoose={() => setChosen(null)}>{t("subtitlesOff")}</SubtitleChoice>
                        {subtitles.map((subtitle, index) => <div key={subtitle.file} className="flex items-center justify-between gap-2">
                            <SubtitleChoice name={download.id} checked={subtitle === selected} onChoose={() => setChosen(subtitle.file)}>{getLabel(subtitle, index)}</SubtitleChoice>
                            {subtitle.is_added && <IconButton hoverColor="red" disabled={saving} className="disabled:opacity-50" title={t("deleteSubtitle")}
                                                              onClick={() => void handleDelete(subtitle.file)}><TrashIcon color="current"/></IconButton>}
                        </div>)}
                    </div>}
                    <div className="flex flex-wrap items-center gap-3 mt-2">
                        <Button disabled={searchingImdb} onClick={() => window.open(getProviderUrl(download, episode, imdb?.imdb_id), "_blank", "noopener,noreferrer")}>{t("findSubtitles")}</Button>
                        <input ref={fileInput} type="file" accept=".srt,.vtt" className="hidden" onChange={(e) => {
                            const newFile = e.target.files?.[0];
                            // the same file can be chosen again after an error
                            e.target.value = "";
                            if (newFile)
                                void handleUpload(newFile);
                        }}/>
                        <Button disabled={saving} variant="outline" onClick={() => fileInput.current?.click()}>{t("addSubtitle")}</Button>
                    </div>
                </div>

                {selected && <p className="text-sm text-gray" aria-live="polite">
                    {t("subtitleOffset", {offset: formatOffset(offset, locale)})} ({t(selected.file in drafts ? "offsetSaving" : "offsetSaved")})
                </p>}
            </div>
        </div>
    </div>);
}

function SubtitleChoice({name, checked, onChoose, children}: {name: string, checked: boolean, onChoose: () => void, children: React.ReactNode}) {
    return (<label className="flex items-center gap-2 py-1 min-w-0 text-sm cursor-pointer hover:text-accent">
        <input type="radio" name={`subtitle-${name}`} checked={checked} onChange={onChoose} className="accent-accent shrink-0"/>
        <span className="truncate">{children}</span>
    </label>);
}
