import React, {Fragment, useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import {useQueryClient} from "@tanstack/react-query";
import {clearView, deleteAdminDownload, markViewAsWatched, refreshAfterViewChange, useAdminDownloads} from "@/services/admin.service";
import useApiMutation from "@/hooks/useApiMutation";
import {removeQuery} from "@/hooks/useApiQuery";
import useModal from "@/contexts/ModalContext";
import {ApiError} from "@/services/apiClient";
import {iAdminView, iAdminViewedDownload, iDownloadList, tDownloadSort} from "@/types/admin";
import {iAxe, MEDIA_TYPES} from "@/types/utils";
import {menuExit} from "@/utils/exitAnimation";
import formatDuration from "@/utils/formatDuration";
import computeTotalPage from "@/utils/computeTotalPage";
import Pagination from "@/components/ui/Pagination";
import SmallText from "@/components/ui/SmallText";
import IconButton from "@/components/ui/Button/IconButton";
import RadioButton from "@/components/ui/Button/RadioButton";
import {EyeIcon, SortIcon, TrashIcon} from "@/components/Icons";
import {MenuAction, useCloseContextMenu} from "@/components/MediaRightClick";
import DownloadStatus from "@/components/admin/DownloadStatus";
import {AdminCell, AdminRow, AdminTable, episodeCode, formatMonthDate, getMediaHref, MediaThumbnail, MediaTitle, UserCell} from "@/components/admin/AdminTable";

const COLUMNS_COUNT = 7;
const DESCENDING_FIRST: tDownloadSort[] = ["date", "size"];

export default function AdminDownloads() {
    const [index, setIndex] = useState(1);
    const [list, setList] = useState<iDownloadList>({sort: "date", order: "desc"});
    const t = useTranslations("adminPanel");
    const tSearch = useTranslations("search");
    const tProfile = useTranslations("profile");
    const locale = useLocale();
    const {execute} = useApiMutation();
    const {openModal} = useModal();
    const queryClient = useQueryClient();
    const [deletingAll, setDeletingAll] = useState(false);
    const {data: downloads} = useAdminDownloads(index, list);
    const lastPage = downloads ? Math.max(1, Math.ceil(downloads.count / downloads.per_page)) : index;
    const outOfRange = index > lastPage;

    if (outOfRange)
        setIndex(lastPage);

    const changeList = (changes: Partial<iDownloadList>) => {
        setList((current) => ({...current, ...changes}));
        setIndex(1);
    };

    const changeSort = (sort: tDownloadSort) => {
        const firstOrder = DESCENDING_FIRST.includes(sort) ? "desc" : "asc";
        const reversedOrder = list.order === "asc" ? "desc" : "asc";
        changeList({sort, order: list.sort === sort ? reversedOrder : firstOrder});
    };

    const renderSort = (sort: tDownloadSort) => <SortButton key={sort} label={t(sort)} order={list.sort === sort ? list.order : undefined} onClick={() => changeSort(sort)}/>;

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

    const confirmDeleteAll = (ids: string[]) => openModal({type: "delete-confirmation", deleteObjId: "downloads", deleteFunc: async () => {
        void deleteAll(ids);
    }});

    const loading = !downloads || (downloads.results.length === 0 && downloads.count > 0);

    const downloadIds = downloads?.results.map(({id}) => id) ?? [];

    const isEmpty = downloads?.count === 0;

    if (isEmpty && !list.type)
        return (<SmallText>{t("noDownloads")}</SmallText>);
    return (<Pagination currentIndex={index} onClick={setIndex} totalPage={computeTotalPage(downloads)} variableMT={true}>
        <AdminTable loading={loading} grouped={true} headers={["",
            <div key="media" className="flex items-center gap-3">
                {renderSort("media")}
                <div role="group" aria-label={t("filterByType")} className="flex items-center gap-1.5 font-body tracking-normal">
                    {[undefined, ...MEDIA_TYPES].map((type) =>
                        <RadioButton key={type ?? "all"} small={true} selected={list.type === type} onClick={() => changeList({type})}>{type ? tSearch(type) : tProfile("all")}</RadioButton>)}
                </div>
            </div>,
            renderSort("user"), renderSort("date"), renderSort("size"), renderSort("status"),
            !loading && downloadIds.length > 0 && <IconButton key="delete-all" onClick={() => confirmDeleteAll(downloadIds)} disabled={deletingAll}
                                    hoverColor="red" title={t("deleteAllTitle")} className="block ml-auto uppercase disabled:opacity-50">{t("deleteAll")}</IconButton>]}>
            {downloads?.results.map((download) => <Fragment key={download.id}>
                <DownloadRow download={download} disabled={deletingAll}/>
                {download.views.map((view, i) => <ViewerRow key={view.id} view={view} isLast={i === download.views.length - 1}/>)}
                <tr aria-hidden={true}><td colSpan={COLUMNS_COUNT} className="h-3 p-0"/></tr>
            </Fragment>)}
        </AdminTable>
        {isEmpty && <SmallText>{t("noDownloads")}</SmallText>}
    </Pagination>);
}

function SortButton({label, order, onClick}: {label: string, order?: iDownloadList["order"], onClick: () => void}) {
    return (<IconButton accent={true} pressed={!!order} onClick={onClick} className="flex items-center gap-1 uppercase">
        {label}
        {order && <SortIcon sideUp={order === "desc"} color="current"/>}
    </IconButton>);
}

function WatchingNow() {
    const t = useTranslations("adminPanel");

    return (<p className="flex items-center gap-1.5 text-xs font-semibold">
        <span className="size-2 rounded-full bg-green motion-safe:animate-pulse"/>
        {t("watchingNow")}
    </p>);
}

const BADGE_CLASSNAME = "rounded-media border px-2 py-0.5 text-xs uppercase font-semibold whitespace-nowrap";

const MENU_SIZE = {width: 230, height: 110};

function ViewMenu({position, setPosition, onWatched, onClear}: {position: iAxe, setPosition: (position?: iAxe) => void, onWatched: () => void, onClear: () => void}) {
    const t = useTranslations("media");

    useCloseContextMenu(setPosition);

    return (<div data-context-menu ref={menuExit} className="animate-menu-in origin-top-left fixed z-50 overflow-hidden custom-shadow-m rounded-media bg-dwhite text-dblack p-1 border" style={{left: position.x, top: position.y}}>
        <MenuAction Icon={EyeIcon} onClick={onWatched}>{t("setAsWatched")}</MenuAction>
        <MenuAction Icon={TrashIcon} onClick={onClear}>{t("clearProgression")}</MenuAction>
    </div>);
}

function StartedViewButton({view}: {view: Pick<iAdminView, "id" | "watched_pourcent">}) {
    const t = useTranslations("adminPanel");
    const locale = useLocale();
    const {execute} = useApiMutation();
    const queryClient = useQueryClient();
    const [position, setPosition] = useState<iAxe>();
    const [saving, setSaving] = useState(false);

    const openMenu = (e: React.MouseEvent) => {
        e.stopPropagation();
        const {left, bottom} = e.currentTarget.getBoundingClientRect();
        setPosition({x: Math.max(0, Math.min(left, window.innerWidth - MENU_SIZE.width)), y: Math.min(bottom + 4, window.innerHeight - MENU_SIZE.height)});
    };

    const changeView = async (change: typeof markViewAsWatched) => {
        setPosition(undefined);
        setSaving(true);
        await execute(async () => {
            await change(locale, view.id);
            await refreshAfterViewChange(queryClient);
        });
        setSaving(false);
    };

    return (<>
        <button type="button" onClick={openMenu} disabled={saving} aria-haspopup="menu" aria-expanded={!!position}
                className={`inline-block transition enabled:hover:bg-dwhite disabled:opacity-50 ${BADGE_CLASSNAME}`}>
            {t("watchedPourcent", {pourcent: view.watched_pourcent})}
        </button>
        {position && <ViewMenu position={position} setPosition={setPosition} onWatched={() => void changeView(markViewAsWatched)} onClear={() => void changeView(clearView)}/>}
    </>);
}

function ViewerRow({view, isLast}: {view: iAdminView, isLast: boolean}) {
    const t = useTranslations("adminPanel");
    const locale = useLocale();
    const className = isLast ? "pb-3" : "";

    return (<AdminRow isFirst={false} isLast={isLast}>
        <AdminCell className={className}/>
        <AdminCell className={className}/>
        <AdminCell className={className}><UserCell user={view.user}/></AdminCell>
        <AdminCell className={`whitespace-nowrap ${className}`}>{view.is_watching ? <WatchingNow/> : formatMonthDate(view.seen_at, locale, true)}</AdminCell>
        <AdminCell className={className}/>
        <AdminCell className={className}>
            {view.watched_pourcent < 100 && !view.is_watching ?
                <StartedViewButton view={view}/> :
                <span className={`inline-block ${BADGE_CLASSNAME}`}>
                    {view.watched_pourcent < 100 ? t("watchedPourcent", {pourcent: view.watched_pourcent}) : t("seen")}
                </span>}
        </AdminCell>
        <AdminCell className={className}/>
    </AdminRow>);
}

function DownloadRow({download, disabled}: {download: iAdminViewedDownload, disabled: boolean}) {
    const t = useTranslations("adminPanel");
    const locale = useLocale();
    const {execute} = useApiMutation();
    const queryClient = useQueryClient();
    const [deleting, setDeleting] = useState(false);
    const {media} = download;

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
    const neverLaunched = download.launch ? download.launch !== "launched" : Date.parse(download.last_watched_at) - Date.parse(download.created_at) < 1000;
    const showPlayback = download.launch === "launched" && download.watched_pourcent === 0 && download.played_seconds !== 0 && !download.is_watching;
    const seenAt = download.seen_at ?? (neverLaunched ? null : download.last_watched_at);
    const requesterListed = download.views.some(({user}) => user.id === download.requested_by?.id);
    const showPourcent = !requesterListed && download.watched_pourcent > 0 && download.watched_pourcent < 100;
    const watchedByUnlisted = download.is_watching && !download.views.some(({is_watching}) => is_watching);
    const episode = episodeCode(download.season_number, download.episode_number);
    const href = getMediaHref(media, download.season_number, download.episode_number);

    return (<AdminRow isLast={download.views.length === 0}>
        <AdminCell className="w-0 py-3"><MediaThumbnail media={media} href={href} pourcent={download.watched_pourcent}/></AdminCell>
        <AdminCell className="max-w-80">
            <MediaTitle title={media.title} episode={episode} href={href}/>
            <p className="flex text-xs text-gray whitespace-pre">
                <span className="truncate" title={download.torrent_title}>{download.torrent_title}</span>
                <span className="shrink-0 uppercase">{[download.is_imported && t("sourceImport"), download.quality, download.language].filter(Boolean).map((detail) => ` · ${detail}`).join("")}</span>
            </p>
        </AdminCell>
        <AdminCell>
            {download.is_preview ?
                <span className="inline-block rounded-media border px-2 py-0.5 text-xs uppercase font-semibold whitespace-nowrap" title={t("automaticTitle")}>{t("automatic")}</span> :
                <UserCell user={download.requested_by}/>}
        </AdminCell>
        <AdminCell className="whitespace-nowrap">
            <p>{formatMonthDate(download.created_at, locale, true)}</p>
            {watchedByUnlisted ?
                <WatchingNow/> :
                download.views.length === 0 && seenAt && <p className="text-xs text-gray">{t("lastWatched", {date: formatMonthDate(seenAt, locale, true)})}</p>}
        </AdminCell>
        <AdminCell className="whitespace-nowrap">{download.size !== null ? `${(download.size / 1024 ** 3).toFixed(2)} GB` : "—"}</AdminCell>
        <AdminCell className="max-w-64">
            <DownloadStatus download={download}/>
            {download.launch && download.launch !== "launched" && <p className={`text-xs mt-1 whitespace-normal ${download.launch === "left" ? "text-red" : "text-gray"}`}>
                {download.launch === "left" && download.left_after !== null ? t("launch.leftAfter", {duration: formatDuration(download.left_after)}) : t(`launch.${download.launch}`)}
            </p>}
            {showPlayback && <p className="text-xs mt-1 whitespace-normal text-gray">
                {download.played_seconds ? t("launch.played", {duration: formatDuration(download.played_seconds)}) : t("launch.unconfirmed")}
            </p>}
            {showPourcent && (download.started_view !== null && !download.is_watching ?
                <div className="mt-1"><StartedViewButton view={{id: download.started_view, watched_pourcent: download.watched_pourcent}}/></div> :
                <p className="text-xs mt-1 text-gray">{t("watchedPourcent", {pourcent: download.watched_pourcent})}</p>)}
        </AdminCell>
        <AdminCell className="w-0 text-right pr-6">
            <IconButton onClick={handleDelete} disabled={deleting || disabled} hoverColor="red" className="disabled:opacity-50" title={t("deleteDownload")}>
                <TrashIcon color="current"/>
            </IconButton>
        </AdminCell>
    </AdminRow>);
}
