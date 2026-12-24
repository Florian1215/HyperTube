"use client";

import React, {useEffect, useRef} from "react";
import CloseButton from "@/components/ui/Button/CloseButton";
import {fadeExit} from "@/utils/exitAnimation";

export default function ModalLayout({children, onCloseAction, title, addMaxWTitle=true, titleClassName=""}: {children: React.ReactNode, onCloseAction?: () => void, title: string, addMaxWTitle?: boolean, titleClassName?: string}) {
    const mouseDownTarget = useRef<EventTarget | null>(null);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && onCloseAction)
                onCloseAction();
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => {document.removeEventListener("keydown", handleKeyDown);};
    }, [onCloseAction]);

    return (<div ref={fadeExit} onMouseDown={(e) => {mouseDownTarget.current = e.target;}}
                 onMouseUp={(e) => {
                     if (onCloseAction && mouseDownTarget.current === e.currentTarget && e.target === e.currentTarget)
                         onCloseAction();
                     mouseDownTarget.current = null;
                 }}
                 className="fixed inset-0 flex justify-center items-center z-50 bg-black/50 animate-backdrop-in">
        <div data-modal-box onClick={(e) => e.stopPropagation()} className="animate-modal-in p-4 sm:p-6 z-60 bg-dwhite rounded-media custom-shadow-l border min-w-9/10 sm:min-w-90 max-w-9/10 sm:max-w-none">
            <div className="flex flex-col items-start">
                <div className="flex justify-between mb-6 w-full">
                    <span className={`uppercase font-wide font-bold font-8xl mr-2 ${addMaxWTitle ? "max-w-80" : ""} ${titleClassName}`}>{title}</span>
                    <CloseButton onClickAction={() => {
                        if (onCloseAction)
                            onCloseAction();
                    }} disabled={onCloseAction === undefined}/>
                </div>
                {children}
            </div>
        </div>
        <div className="custom-noise-bg z-40 animate-fade-in" />
    </div>);
}
