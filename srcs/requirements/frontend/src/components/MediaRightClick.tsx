import React, {useEffect, useState} from "react";
import useAuth from "@/contexts/AuthContext";
import {deleteMediaProgress, hideRequestedMedia, syncMediaProgress, updateMediaProgress, updateSeriePause} from "@/services/medias.service";
import {iMedia, iMediaDetails, iProgress} from "@/types/media";
import apiClient, {ApiError} from "@/services/apiClient";
import useNotification from "@/contexts/NotificationContext";
import {useLocale, useTranslations} from "next-intl";
import {useQueryClient} from "@tanstack/react-query";
import {iUser} from "@/types/user";
import {BookmarkIcon, EditIcon, EyeIcon, HeartIcon, PlayPauseIcon, StarIcon, TrashIcon} from "@/components/Icons";
import {iAxe} from "@/types/utils";
import {menuExit} from "@/utils/exitAnimation";
import useLike from "@/hooks/useLike";
import useWatchlist from "@/hooks/useWatchlist";
import useModal from "@/contexts/ModalContext";
import hasPerm from "@/utils/hasPerm";


const CLOSE_MENUS_EVENT = "close-media-menus";

export default function MediaRightClick({user, media, contextMenu, setContextMenu, seasonNumber, episodeNumber, progress = media}: {user: iUser, media: iMedia, contextMenu?: iAxe, setContextMenu: (val?: iAxe) => void, seasonNumber?: number, episodeNumber?: number, progress?: Pick<iProgress, "complete" | "pourcent"> & {progress?: number, watched_at?: string | null}}) {
    const {addNotification} = useNotification();
    const t = useTranslations("media");
    const tError = useTranslations("notifications.error");
    const queryClient = useQueryClient();
    const toggleWatchlist = useWatchlist();
    const toggleLike = useLike();
    const {openModal} = useModal();
    const locale = useLocale();

    useCloseContextMenu(setContextMenu);

    const handleAction = async (action: () => Promise<iProgress | null>) => {
        try {
            const data = await action();
            syncMediaProgress(queryClient, user.id, media, data ?? undefined, episodeNumber);
            setContextMenu(undefined);
        } catch (e) {
            addNotification(tError("failedChangeProgression", {error: e instanceof ApiError ? e.message : String(e)}), "error");
        }
    };

    const hideFromContinueWatching = async () => {
        setContextMenu(undefined);
        try {
            await hideRequestedMedia(queryClient, user.id, media);
        } catch (e) {
            addNotification(e instanceof ApiError ? e.message : tError("unknown"), "error");
        }
    };

    const togglePause = async () => {
        setContextMenu(undefined);
        try {
            await updateSeriePause(queryClient, media, media.watch_state !== "paused");
        } catch (e) {
            addNotification(e instanceof ApiError ? e.message : tError("unknown"), "error");
        }
    };

    const openFeatureModal = async () => {
        setContextMenu(undefined);
        try {
            const details = "backdrops_url" in media ? media as iMediaDetails : await apiClient<iMediaDetails>(`${media.type}/${media.id}/`, locale);
            openModal({type: "set-feature", media: details});
        } catch (e) {
            addNotification(e instanceof ApiError ? e.message : tError("unknown"), "error");
        }
    };

    if (contextMenu)
        return (<div data-context-menu ref={menuExit} className="animate-menu-in origin-top-left fixed z-50 overflow-hidden custom-shadow-m rounded-media bg-dwhite p-1 border" style={{left: contextMenu.x, top: contextMenu.y}}
             onClick={(e) => e.stopPropagation()}
             onPointerDown={(e) => e.stopPropagation()}
        >
            {media.requested && <MenuAction Icon={({size}: {size: number}) => <EyeIcon size={size} crossed={true}/>} onClick={() => void hideFromContinueWatching()}>{t("hideFromContinueWatching")}</MenuAction>}
            {media.watch_state && <MenuAction Icon={() => <span className="w-5 flex justify-center"><PlayPauseIcon size={16} color="dblack" isPlaying={media.watch_state === "watching"}/></span>}
                                              onClick={() => void togglePause()}>{t(media.watch_state === "paused" ? "resumeSerie" : "pauseSerie")}</MenuAction>}
            <MenuAction Icon={({size}: {size: number}) => <BookmarkIcon size={size} filled={media.in_watchlist}/>} onClick={() => {
                setContextMenu(undefined);
                void toggleWatchlist(media);
            }}>{t(media.in_watchlist ? "removeFromWatchlist" : "addToWatchlist")}</MenuAction>
            {(media.seen || media.liked) && <MenuAction Icon={({size}: {size: number}) => <HeartIcon size={size} color="red" filled={media.liked}/>} onClick={() => {
                setContextMenu(undefined);
                void toggleLike(media);
            }}>{t(media.liked ? "unlike" : "like")}</MenuAction>}
            {(media.type === "movies" || episodeNumber !== undefined) && <MenuAction Icon={EditIcon} onClick={() => {
                setContextMenu(undefined);
                openModal({type: "log-media", logMedia: {media, seasonNumber, episodeNumber, rewatch: progress.complete}});
            }}>{t("logMedia", {type: episodeNumber !== undefined ? "episode" : "movie"})}</MenuAction>}
            {hasPerm(user, "medias.can_recommend_medias") && <MenuAction Icon={({size}: {size: number}) => <StarIcon size={size} color="dblack"/>} onClick={() => void openFeatureModal()}>{t("setFeature")}</MenuAction>}
            {progress.complete ?
                (progress.watched_at ?
                    <MenuAction Icon={TrashIcon} onClick={() => handleAction(() => deleteMediaProgress(media?.id, media.type, seasonNumber, episodeNumber))}>{t("deleteLog", {type: episodeNumber !== undefined ? "episode" : "movie"})}</MenuAction> :
                    <MenuAction Icon={({size}: {size: number}) => <EyeIcon size={size} crossed={true}/>} onClick={() => handleAction(() => deleteMediaProgress(media?.id, media.type, seasonNumber, episodeNumber))}>{t("setAsNotWatched")}</MenuAction>) :
                <MenuAction Icon={EyeIcon} onClick={() => handleAction(() => updateMediaProgress(media?.id, media.type, 0, 100, true, (progress.progress ?? 0) > 0, seasonNumber, episodeNumber))}>{t("setAsWatched")}</MenuAction>
            }
            {!progress.complete && progress.pourcent > 0 && progress.pourcent < 100 && <MenuAction Icon={TrashIcon} onClick={() => handleAction(() => deleteMediaProgress(media?.id, media.type, seasonNumber, episodeNumber))}>{t("clearProgression")}</MenuAction>}
        </div>);
    return null;
}

/** Closes a context menu on any click, scroll, Escape or other context menu. */
export function useCloseContextMenu(setContextMenu: (val?: iAxe) => void) {
    useEffect(() => {
        const closeMenu = () => setContextMenu(undefined);

        const handleKeyDown = (ev: KeyboardEvent) => {
            if (ev.key === "Escape") {
                setContextMenu(undefined);
            }
        };

        document.addEventListener("click", closeMenu);
        document.addEventListener("keydown", handleKeyDown);
        document.addEventListener("contextmenu", closeMenu, true);
        document.addEventListener(CLOSE_MENUS_EVENT, closeMenu);
        window.addEventListener("scroll", closeMenu, true);

        return () => {
            document.removeEventListener("click", closeMenu);
            document.removeEventListener("keydown", handleKeyDown);
            document.removeEventListener("contextmenu", closeMenu, true);
            document.removeEventListener(CLOSE_MENUS_EVENT, closeMenu);
            window.removeEventListener("scroll", closeMenu, true);
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
}

let lastPointerType: string | undefined;
if (typeof window !== "undefined")
    window.addEventListener("pointerdown", (e) => lastPointerType = e.pointerType, {capture: true, passive: true});

export function isTouchClick(e: React.MouseEvent) {
    const type = lastPointerType ?? (e.nativeEvent as PointerEvent).pointerType;
    return type ? type !== "mouse" : window.matchMedia("(pointer: coarse)").matches;
}

export function openMenuOnTouch(onContextMenu?: (e: React.MouseEvent) => void) {
    return (e: React.MouseEvent) => {
        // Ignore taps inside an open menu: it is rendered within the same element,
        // so this capture handler would otherwise reopen it under the finger.
        if (!onContextMenu || !isTouchClick(e) || (e.target as Element).closest("[data-context-menu]"))
            return;
        e.stopPropagation();
        document.dispatchEvent(new Event(CLOSE_MENUS_EVENT));
        onContextMenu(e);
    };
}

export function useMediaRightClick(media?: iMedia) {
    const {user} = useAuth();
    const [contextMenu, setContextMenu] = useState<iAxe>();

    const onContextMenu = (e: React.MouseEvent) => {
        if (!user || !media)
            return;
        e.preventDefault();
        setContextMenu({x: e.clientX, y: e.clientY});
    };

    const menu = user && media ? <MediaRightClick user={user} media={media} contextMenu={contextMenu} setContextMenu={setContextMenu}/> : null;
    return {onContextMenu, menu};
}

export function MenuAction({children, onClick, Icon}: {children: React.ReactNode, onClick: () => void, Icon?: React.ElementType}) {
    return (<button onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
    }} className="flex items-center gap-2 w-full pl-3 pr-6 py-2 text-left text-sm transition hover:bg-dwhite-light rounded-media">
        {Icon && <Icon size={20}/>}
        {children}
    </button>)
}
