"use client";

import React, {useEffect, useRef} from "react";
import useModal from "@/contexts/ModalContext";
import Search from "@/components/Search";
import Navbar from "@/components/layout/Navbar";
import {searchExit} from "@/utils/exitAnimation";
import {usePathname} from "@/i18n/navigation";

export default function SearchModal() {
    const {searchOpen, closeSearch, activeModal} = useModal();
    const mouseDownTarget = useRef<EventTarget | null>(null);
    const hasModal = activeModal.type !== null;
    const pathname = usePathname();

    useEffect(() => {
        if (!searchOpen || hasModal)
            return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape")
                closeSearch();
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [searchOpen, hasModal, closeSearch]);

    useEffect(() => {
        closeSearch();
    }, [pathname, closeSearch]);

    if (!searchOpen)
        return null;

    // at the top of the page this navbar covers the one of the page: it only comes down when that one is out of sight
    const scrolled = window.scrollY > 0;
    const isBackground = (e: React.MouseEvent) => e.target === e.currentTarget || (e.target as HTMLElement).dataset.searchBackground !== undefined;

    return (<div ref={searchExit} className="fixed inset-0 z-40 overflow-hidden">
        {/* its own layer: only its opacity changes, nothing is painted again during the animation */}
        <div className="absolute inset-0 bg-black/70 animate-fade-in"/>
        <div className="custom-noise-bg animate-fade-in"/>
        {/* a column: the navbar and the search bar stay in place, only the results of Search scroll */}
        <div className="absolute inset-0 flex flex-col"
             onMouseDown={(e) => {mouseDownTarget.current = e.target;}}
             onMouseUp={(e) => {
                 if (isBackground(e) && mouseDownTarget.current === e.target)
                     closeSearch();
                 mouseDownTarget.current = null;
             }}
             onClick={(e) => {
                 if ((e.target as HTMLElement).closest("a"))
                     closeSearch();
             }}>
            {/* above the input and the close button of the search (z-10 and z-20): the menu of the profile opens over them */}
            <div className={`relative z-30 bg-dwhite shrink-0 pr-(--scrollbar-width) ${scrolled ? "animate-search-down" : ""}`}>
                <Navbar/>
            </div>
            <Search modal={true}/>
        </div>
    </div>);
}
