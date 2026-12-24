import React from "react";
import {LetterboxdIcon, UpRightArrowIcon} from "@/components/Icons";
import Button from "@/components/ui/Button/Button";
import {openLetterboxd} from "@/services/letterboxd.service";

/** Opens the page of a movie on Letterboxd: only the logo and an arrow, the label is in the tooltip. */
export default function LetterboxdButton({movieId, label, className="", darkMode}: {movieId: string | number, label: string, className?: string, darkMode?: boolean}) {
    return (<Button variant="outline" darkMode={darkMode} className={`px-2! sm:px-4! ${className}`} onClick={() => openLetterboxd(movieId)}>
        <span title={label} className="flex items-center gap-1.5 sm:gap-2">
            <LetterboxdIcon className="h-3 sm:h-4 w-auto"/>
            <UpRightArrowIcon size={11} color="current"/>
            <span className="sr-only">{label}</span>
        </span>
    </Button>);
}
