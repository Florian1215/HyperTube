import React, {useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import {useQueryClient} from "@tanstack/react-query";
import {deleteAdminDownload, useAdminDownloads} from "@/services/admin.service";
import useApiMutation from "@/hooks/useApiMutation";
import {removeQuery} from "@/hooks/useApiQuery";
import useModal from "@/contexts/ModalContext";
import {ApiError} from "@/services/apiClient";
import {iAdminDownload, tDownloadStatus} from "@/types/admin";
import computeTotalPage from "@/utils/computeTotalPage";
import Pagination from "@/components/ui/Pagination";
import SmallText from "@/components/ui/SmallText";
import IconButton from "@/components/ui/Button/IconButton";
import {TrashIcon} from "@/components/Icons";
import {AdminCell, AdminRow, AdminTable, episodeCode, formatDateTime, MediaThumbnail, UserCell} from "@/components/admin/AdminTable";

const STATUS_CLASSNAMES: Record<tDownloadStatus, string> = {
    "not-downloaded": "bg-dwhite-light text-dblack",
    downloading: "bg-blue text-black",
    transcoding: "bg-yellow text-black",
    completed: "bg-green text-black",
    error: "bg-red text-black",
};

/** Every download of the site, like the Django admin list: who asked for it, when, and its status. */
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

    if (downloads && downloads.count === 0)
        return (<SmallText>{t("noDownloads")}</SmallText>);
    return (<Pagination currentIndex={index} onClick={setIndex} totalPage={computeTotalPage(downloads)} variableMT={true}>
        <AdminTable loading={loading} headers={["", t("media"), t("requestedBy"), t("requestedAt"), t("size"), t("status"),
            !loading && <IconButton key="delete-all" onClick={() => confirmDeleteAll(downloads.results.map((download) => download.id))} disabled={deletingAll}
                                    hoverColor="red" title={t("deleteAllTitle")} className="block ml-auto uppercase disabled:opacity-50">{t("deleteAll")}</IconButton>]}>
            {downloads?.results.map((download) => <DownloadRow key={download.id} download={download} disabled={deletingAll}/>)}
        </AdminTable>
    </Pagination>);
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
    const episode = episodeCode(download.season_number, download.episode_number);
    const href = `/${media.type}/${media.id}` + (download.episode_number !== null ? `?season=${download.season_number}&episode=${download.episode_number}` : "");

    return (<AdminRow>
        <AdminCell className="w-0"><MediaThumbnail media={media} href={href}/></AdminCell>
        <AdminCell className="max-w-80">
            <p className="font-semibold uppercase truncate">{media.title}{episode && <span className="font-light ml-2">{episode}</span>}</p>
            <p className="text-xs text-gray truncate" title={download.torrent_title}>{download.torrent_title}</p>
            <p className="text-xs text-gray uppercase">{[download.quality, download.language].filter(Boolean).join(" · ")}</p>
        </AdminCell>
        <AdminCell><UserCell user={download.requested_by}/></AdminCell>
        <AdminCell className="whitespace-nowrap">
            <p>{formatDateTime(download.created_at, locale)}</p>
            <p className="text-xs text-gray">{t("lastWatched", {date: formatDateTime(download.last_watched_at, locale)})}</p>
        </AdminCell>
        <AdminCell className="whitespace-nowrap">{download.size !== null ? `${(download.size / 1024 ** 3).toFixed(2)} GB` : "—"}</AdminCell>
        <AdminCell className="max-w-64">
            <span className={`inline-block rounded-xs px-2 py-0.5 text-xs uppercase font-semibold whitespace-nowrap ${STATUS_CLASSNAMES[download.status]}`}>
                {t(`statuses.${download.status}`)}{download.status === "downloading" || (download.status === "transcoding" && download.progress < 100) ? ` ${Math.round(download.progress)}%` : ""}
            </span>
            {download.error && <p className="text-xs text-red mt-1 line-clamp-2 break-all" title={download.error}>{download.error}</p>}
        </AdminCell>
        <AdminCell className="w-0 text-right">
            <IconButton onClick={handleDelete} disabled={deleting || disabled} hoverColor="red" className="disabled:opacity-50" title={t("deleteDownload")}>
                <TrashIcon color="current"/>
            </IconButton>
        </AdminCell>
    </AdminRow>);
}
