"use client";

import useModal from "@/contexts/ModalContext";
import {useLocale, useTranslations} from "next-intl";
import useGenres from "@/hooks/useGenres";
import {tLocale} from "@/i18n/routing";
import {iGenre} from "@/types/genre";
import {Dispatch, SetStateAction, useEffect, useState} from "react";
import GenreTag from "@/components/GenreTag";

export default function GenreTags({genreIds, genreCount, className="", tagClassName, limit, setFilterGenreAction}: {genreIds?: number[], genreCount?: number, className?: string, tagClassName?: (index: number) => string, limit?: number, setFilterGenreAction?: Dispatch<SetStateAction<iGenre[]>>}) {
    let addLimit = false;
    const {openModal, closeModal} = useModal();

    const t = useTranslations("search");
    const locale = useLocale() as tLocale;
    const {data} = useGenres(locale);
    const [randomGenres, setRandomGenres] = useState<iGenre[]>([]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setRandomGenres([...(data?.genres ?? [])].sort(() => Math.random() - 0.5).slice(0, genreCount));
    }, [data, genreCount]);

    if (!data?.genres)
        return;
    let showGenres: iGenre[] = data.genres;
    if (genreIds && limit !== undefined && genreIds?.length > limit) {
        addLimit = true;
        showGenres = data.genres.filter(g => genreIds.includes(g.id)).slice(0, limit);
    } else if (genreIds)
        showGenres = data.genres.filter(g => genreIds.includes(g.id));
    else if (genreCount)
        showGenres = randomGenres;

    return (<div className={`flex gap-2 sm:gap-4 flex-wrap ${className}`}>
        {showGenres.map((genre, i) => (<GenreTag key={genre.id} className={tagClassName?.(i)} closeModal={closeModal} setFilterGenre={setFilterGenreAction}>{genre}</GenreTag>))}
        {addLimit && genreIds && <button title={t("allGenres")} aria-label={t("allGenres")} className="relative hover:text-accent" onClick={() => {
            openModal({type: "genre", genres: genreIds, setFilterGenre: setFilterGenreAction});
        }}>+{genreIds.length - showGenres.length}</button>}
    </div>);
}
