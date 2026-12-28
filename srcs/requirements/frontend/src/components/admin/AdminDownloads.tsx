import React, {useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import {useQueryClient} from "@tanstack/react-query";
import {deleteAdminDownload, useAdminDownloads} from "@/services/admin.service";
import useApiMutation from "@/hooks/useApiMutation";
import {removeQuery} from "@/hooks/useApiQuery";
import useModal from "@/contexts/ModalContext";
import {ApiError} from "@/services/apiClient";
import {iAdminDownload, iAdminView} from "@/types/admin";
import formatDuration from "@/utils/formatDuration";
import computeTotalPage from "@/utils/computeTotalPage";
import Pagination from "@/components/ui/Pagination";
import SmallText from "@/components/ui/SmallText";
import IconButton from "@/components/ui/Button/IconButton";
import {TrashIcon} from "@/components/Icons";
import DownloadStatus from "@/components/admin/DownloadStatus";
import {AdminCell, AdminRow, AdminTable, episodeCode, formatMonthDate, getMediaHref, MediaThumbnail, MediaTitle, UserCell} from "@/components/admin/AdminTable";

/** Every download of the site, like the Django admin list: who asked for it, when, and its status. Between them, who else watched their videos and when. */
export default function AdminDownloads() {
    const [index, setIndex] = useState(1);
    const t = useTranslations("adminPanel");
    const locale = useLocale();
    const {execute} = useApiMutation();
    const {openModal} = useModal();
    const queryClient = useQueryClient();
    const [deletingAll, setDeletingAll] = useState(false);
    const {data: downloads} = useAdminDownloads(index);
    // the last page that still has downloads: the count is lowered right away when one is deleted
    const lastPage = downloads ? Math.max(1, Math.ceil(downloads.count / downloads.per_page)) : index;
    const outOfRange = index > lastPage;

    // every download of the current page was deleted: go back to the last page that still has some
    if (outOfRange)
        setIndex(lastPage);

    const deleteAll = async (ids: string[]) => {
        setDeletingAll(true);
        await execute(async () => {
            let failure: ApiError | undefined;
            try {
                for (const id of ids) {
                    try {
                        await deleteAdminDownload(locale, id);
                        removeQuery(queryClient, ["admin-downloads"], id);
                    } catch (error) {
                        // the files of this one cannot be removed: the others are still deleted, and a single error is shown
                        if (!(error instanceof ApiError) || error.status === 401)
                            throw error;
                        failure ??= error;
                    }
                }
            } finally {
                await queryClient.invalidateQueries({queryKey: ["admin-downloads"]});
                await queryClient.invalidateQueries({queryKey: ["admin-users"]});
            }
            if (failure)
                throw failure;
        });
        setDeletingAll(false);
    };

    // only the downloads displayed when it's clicked, never the ones of the other pages
    const confirmDeleteAll = (ids: string[]) => openModal({type: "delete-confirmation", deleteObjId: "downloads", deleteFunc: async () => {
        void deleteAll(ids);
    }});

    // the page is emptied before the next downloads are loaded: the table is loading until then
    const loading = !downloads || (downloads.results.length === 0 && downloads.count > 0);

    // a view isn't a file: there is nothing to delete
    const downloadIds = downloads?.results.filter(({kind}) => kind === "download").map(({id}) => id) ?? [];

    if (downloads && downloads.count === 0)
        return (<SmallText>{t("noDownloads")}</SmallText>);
    return (<Pagination currentIndex={index} onClick={setIndex} totalPage={computeTotalPage(downloads)} variableMT={true}>
        <AdminTable loading={loading} headers={["", t("media"), t("user"), t("date"), t("size"), t("status"),
            !loading && downloadIds.length > 0 && <IconButton key="delete-all" onClick={() => confirmDeleteAll(downloadIds)} disabled={deletingAll}
                                    hoverColor="red" title={t("deleteAllTitle")} className="block ml-auto uppercase disabled:opacity-50">{t("deleteAll")}</IconButton>]}>
            {downloads?.results.map((row) => row.kind === "view" ?
                <ViewRow key={row.id} view={row}/> :
                <DownloadRow key={row.id} download={row} disabled={deletingAll}/>)}
        </AdminTable>
    </Pagination>);
}

function ViewRow({view}: {view: iAdminView}) {
    const t = useTranslations("adminPanel");
    const locale = useLocale();
    const {media} = view;
    const href = getMediaHref(media, view.season_number, view.episode_number);

    return (<AdminRow>
        <AdminCell className="w-0 py-3"><MediaThumbnail media={media} href={href} pourcent={view.watched_pourcent}/></AdminCell>
        <AdminCell className="max-w-80"><MediaTitle title={media.title} episode={episodeCode(view.season_number, view.episode_number)} href={href}/></AdminCell>
        <AdminCell><UserCell user={view.user}/></AdminCell>
        <AdminCell className="whitespace-nowrap">{formatMonthDate(view.seen_at, locale, true)}</AdminCell>
        <AdminCell>—</AdminCell>
        <AdminCell className="max-w-64">
            <span className="inline-block rounded-media border px-2 py-0.5 text-xs uppercase font-semibold whitespace-nowrap">{t("view")}</span>
            <p className="text-xs mt-1 text-gray">{t("watchedPourcent", {pourcent: view.watched_pourcent})}</p>
        </AdminCell>
        <AdminCell/>
    </AdminRow>);
}

function DownloadRow({download, disabled}: {download: iAdminDownload, disabled: boolean}) {
    const t = useTranslations("adminPanel");
    const locale = useLocale();
    const {execute} = useApiMutation();
    const queryClient = useQueryClient();
    const [deleting, setDeleting] = useState(false);
    const {media} = download;

    // deleted right away, without confirmation; on failure (files that cannot be removed) a notification shows the error and the download stays in the list
    const handleDelete = async () => {
        setDeleting(true);
        await execute(async () => {
            await deleteAdminDownload(locale, download.id);
            removeQuery(queryClient, ["admin-downloads"], download.id);
            await queryClient.invalidateQueries({queryKey: ["admin-downloads"]});
            await queryClient.invalidateQueries({queryKey: ["admin-users"]});
        });
        setDeleting(false);
    };
    // its last view is the date of its creation until a player loads it: the only sign for the ones nobody waited for
    const neverLaunched = download.launch ? download.launch !== "launched" : Date.parse(download.last_watched_at) - Date.parse(download.created_at) < 1000;
    // the view of who started it, on the same line: the last time it was played can be by someone else
    const seenAt = download.seen_at ?? (neverLaunched ? null : download.last_watched_at);
    const episode = episodeCode(download.season_number, download.episode_number);
    const href = getMediaHref(media, download.season_number, download.episode_number);

    return (<AdminRow>
        <AdminCell className="w-0 py-3"><MediaThumbnail media={media} href={href} pourcent={download.watched_pourcent}/></AdminCell>
        <AdminCell className="max-w-80">
            <MediaTitle title={media.title} episode={episode} href={href}/>
            {/* only the name of the torrent is cut when it's too long */}
            <p className="flex text-xs text-gray whitespace-pre">
                <span className="truncate" title={download.torrent_title}>{download.torrent_title}</span>
                <span className="shrink-0 uppercase">{[download.is_imported && t("sourceImport"), download.quality, download.language].filter(Boolean).map((detail) => ` · ${detail}`).join("")}</span>
            </p>
        </AdminCell>
        <AdminCell><UserCell user={download.requested_by}/></AdminCell>
        <AdminCell className="whitespace-nowrap">
            <p>{formatMonthDate(download.created_at, locale, true)}</p>
            {seenAt && <p className="text-xs text-gray">{t("lastWatched", {date: formatMonthDate(seenAt, locale, true)})}</p>}
        </AdminCell>
        <AdminCell className="whitespace-nowrap">{download.size !== null ? `${(download.size / 1024 ** 3).toFixed(2)} GB` : "—"}</AdminCell>
        <AdminCell className="max-w-64">
            <DownloadStatus download={download}/>
            {download.launch && <p className={`text-xs mt-1 whitespace-normal ${download.launch === "left" ? "text-red" : "text-gray"}`}>
                {download.launch === "left" && download.left_after !== null ? t("launch.leftAfter", {duration: formatDuration(download.left_after)}) : t(`launch.${download.launch}`)}
            </p>}
            {download.watched_pourcent > 0 && <p className="text-xs mt-1 text-gray">{t("watchedPourcent", {pourcent: download.watched_pourcent})}</p>}
        </AdminCell>
        <AdminCell className="w-0 text-right pr-6">
            <IconButton onClick={handleDelete} disabled={deleting || disabled} hoverColor="red" className="disabled:opacity-50" title={t("deleteDownload")}>
                <TrashIcon color="current"/>
            </IconButton>
        </AdminCell>
    </AdminRow>);
}
