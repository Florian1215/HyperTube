import React, {useEffect, useState} from "react";
import useModal from "@/contexts/ModalContext";
import {iGenre} from "@/types/genre";
import useResponsiveSize from "@/hooks/useResponsiveSize";
import {useTranslations} from "next-intl";
import CloseButton from "@/components/ui/Button/CloseButton";
import IconButton from "@/components/ui/Button/IconButton";
import {SortIcon} from "@/components/Icons";
import {iMedia} from "@/types/media";
import TextButton from "@/components/ui/Button/TextButton";
import useAuth from "@/contexts/AuthContext";
import MediaCardList from "@/app/search/MediaCardList";
import {iSort, tSort} from "@/types/utils";
import SmallText from "@/components/ui/SmallText";

export default function MediasList({mediaSets, sort, changeSort, genre, onFilterEmptyChange} : {mediaSets?: iMedia[], sort: iSort, changeSort: (type: tSort, side: boolean) => void, genre: undefined | iGenre, onFilterEmptyChange?: (empty: boolean) => void}) {
    const {openModal} = useModal();
    const {user} = useAuth();
    const [filterGenre, setFilterGenre] = useState<iGenre[]>(genre === undefined ? [] : [genre])
    const size = useResponsiveSize();
    const t = useTranslations("search");

    const sortOptions: {type: tSort, label: string}[] = [
        {type: "title", label: t("sort.title")},
        {type: "year", label: t("sort.year")},
        {type: "genre", label: t("sort.genre")},
        {type: "grade", label: t("sort.rating")},
    ];

    let sortedMedias = mediaSets && [...mediaSets];
    if (sortedMedias) {
        if (sort.type === "grade")
            sortedMedias.sort((a, b) => a.rating - b.rating);
        else if (sort.type === "year")
            sortedMedias.sort((a, b) => parseInt(a.year) - parseInt(b.year));
        else if (sort.type === "title")
            sortedMedias.sort((a, b) => b.title.localeCompare(a.title));

        if (sort.type && sort.side)
            sortedMedias.reverse();

        if (filterGenre.length > 0 && size === "xl")
            sortedMedias = sortedMedias.filter(m => {
                for (let i = 0; i < filterGenre.length; i++) {
                    if (m.genres && !m.genres.includes(filterGenre[i].id))
                        return false;
                }
                return true;
            })
    }


    // the genres are filtered on the loaded pages only: the search stops loading more when none match
    const filterEmpty = filterGenre.length > 0 && size === "xl" && !!sortedMedias && sortedMedias.length === 0;
    useEffect(() => {
        onFilterEmptyChange?.(filterEmpty);
    }, [filterEmpty, onFilterEmptyChange]);
    useEffect(() => () => onFilterEmptyChange?.(false), [onFilterEmptyChange]);

    const openGenreModal = () => openModal({type: "filter-genre", filterGenre: [filterGenre, setFilterGenre]})
    const handleSort = (sortOption: tSort) => {
        if (sortOption === "genre")
            openGenreModal();
        else
            changeSort(sortOption, sort.type === sortOption ? !sort.side : true);
    }

    const deleteGenre = (genre: iGenre[]) => {
        let newGenre = filterGenre.filter(g => !genre.find(deletedGenre => deletedGenre.id === g.id));
        if (newGenre.length === filterGenre.length)
            newGenre = filterGenre.slice(0, 2);
        setFilterGenre(newGenre);
    }

    const classNames = ["sm:pl-3", "", "*:hidden lg:*:flex", "*:hidden sm:*:flex"]

    return (<div>
        <table className="table-fixed w-full overflow-hidden">
            <colgroup>
                <col className="w-30 sm:w-55 xl:w-80" />
                <col />
                <col className="w-0" />
                <col className="w-0 lg:w-1/5" />
                <col className="w-0 sm:w-20" />
                <col className="w-0 sm:w-34 xl:w-44" />
            </colgroup>

            <thead>
            <tr className="text-left align-top">
                <th />
                {sortOptions.map((sortOption, i) =>
                    <th key={sortOption.type} className={classNames[i]}>
                        <IconButton accent={true} className={`relative gap-1 flex items-center capitalize whitespace-nowrap font-normal text-xs sm:text-base ${sortOption.type === "year" ? " -left-14 sm:-left-20 md:-left-30 xl:-left-45 2xl:-left-80" : ""}`}
                                onClick={() => handleSort(sortOption.type)}>
                            {sortOption.label} {sortOption.type === sort.type && <SortIcon sideUp={sort.side} color="current"/>}
                        </IconButton>
                        {sortOption.type === "genre" && <SelectedGenre genres={filterGenre} deleteGenre={deleteGenre} openGenreModal={openGenreModal}/>}
                    </th>
                )}
                <th />
            </tr>
            </thead>
            <tbody className="divide-gray divide-y">
            {sortedMedias ?
                sortedMedias.map((media) => (<MediaCardList key={media.id} media={media} setFilterGenre={setFilterGenre} user={user}/>)) :
                [...Array(6)].map((_, i) => (<MediaCardList key={i} setFilterGenre={setFilterGenre}/>))
            }
            </tbody>
        </table>
        {(sortedMedias && sortedMedias.length === 0) &&
            <div className="flex gap-2 items-center justify-center">
                <SmallText className="font-light" italic={false}>{t("noResults")}.</SmallText>
                <TextButton className="italic py-4 hover:text-accent" onClick={() => deleteGenre(filterGenre)}>{t("noResultsResetFilter")}</TextButton>
            </div>}
    </div>);
}

function SelectedGenre({genres, deleteGenre, openGenreModal}: {genres: iGenre[], deleteGenre:(genre: iGenre[]) => void, openGenreModal: () => void}) {
    const showGenres = genres.slice(0, 2);
    const t = useTranslations("search");

    // the separator is outside the close button: only the cross moves on hover
    const GenreTag = (id: number, name: string, onClick: () => void) => <div key={id} className="rounded-media border flex items-center">
        <span onClick={openGenreModal} className="font-hairline tracking-wider text-sm px-2 whitespace-nowrap cursor-pointer">{name}</span>
        <span className="border-l self-stretch flex items-center">
            <CloseButton size={20} className="px-1" onClickAction={onClick}/>
        </span>
    </div>;

    return (<div className="flex gap-2">
        {showGenres.map((genre, index) => GenreTag(index, genre.name, () => deleteGenre([genre])))}
        {genres.length > 2 && GenreTag(-1, t("selectedGenres.more", {count: genres.length - 2}), () => deleteGenre(genres.slice(2)))}
    </div>);
}
