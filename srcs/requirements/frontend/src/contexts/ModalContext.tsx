"use client";

import React, {createContext, Dispatch, SetStateAction, useCallback, useContext, useLayoutEffect, useState} from "react";
import {iGenre} from "@/types/genre";
import {iMedia, iMediaDetails, iPeople, iTorrent, iWatchedBy} from "@/types/media";
import {iUpdate} from "@/types/update";
import {iUser} from "@/types/user";
import lockScroll from "@/utils/lockScroll";

type ModalType = "signin" | "register" | "genre" | "filter-genre" | "delete-confirmation" | "select-torrent" | "credits" | "watched-by" | "set-feature" | "log-media" | "update" | "follows" | "blocked" | null;

export interface ModalState {
    type: ModalType;
    genres?: number[];
    filterGenre?: [filterGenre: iGenre[], handleFilterGenre: (newGenres: iGenre[]) => void];
    setFilterGenre?: Dispatch<SetStateAction<iGenre[]>>
    deleteObjId?: number | string
    // under the title, to warn about what will be lost
    deleteMessage?: string
    deleteFunc?: (objId: number | string) => Promise<void>;
    token?: string
    torrents?: iTorrent[]
    setTorrentId?: (selectTorrentId: string) => void
    // gives the torrent selected after the change, undefined when it failed
    setDefaultTorrent?: (torrentId: string | null) => Promise<string | null | undefined>
    noClose?: boolean
    reload?: () => void
    appId?: number
    pageIndex?: number
    cast?: iPeople[]
    crew?: iPeople[]
    media?: iMediaDetails
    watchedBy?: iWatchedBy[]
    tab?: "info" | "cast" | "crew"
    logMedia?: {media: iMedia, seasonNumber?: number, episodeNumber?: number, rewatch: boolean}
    update?: iUpdate
    follows?: {user: iUser, list: "following" | "followers"}
}

interface ModalContextType {
    activeModal: ModalState;
    openModal: (modal: ModalState) => void;
    closeModal: () => void;
    searchOpen: boolean;
    openSearch: () => void;
    closeSearch: () => void;
}

const ModalContext = createContext<ModalContextType | null>(null);

export function ModalProvider({children}: {children: React.ReactNode}) {
    const [activeModal, setActiveModal] = useState<ModalState>({type: null});

    const openModal = (modal: ModalState) => setActiveModal(modal);
    const closeModal = () => setActiveModal({type: null});
    const [searchOpen, setSearchOpen] = useState(false);
    const openSearch = useCallback(() => setSearchOpen(true), []);
    const closeSearch = useCallback(() => setSearchOpen(false), []);

    const locked = activeModal.type !== null || searchOpen;

    useLayoutEffect(() => {
        if (locked)
            return lockScroll();
    }, [locked]);

    return (<ModalContext.Provider value={{activeModal, openModal, closeModal, searchOpen, openSearch, closeSearch}}>
        {children}
    </ModalContext.Provider>);
}

export default function useModal() {
    const context = useContext(ModalContext);
    if (!context)
        throw new Error("useModal must be used inside ModalProvider");
    return context;
}
