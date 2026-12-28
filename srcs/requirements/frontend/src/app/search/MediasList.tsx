import React, {Dispatch, ReactNode, SetStateAction, useEffect, useState} from "react";
import useModal from "@/contexts/ModalContext";
import {iGenre} from "@/types/genre";
import {useTranslations} from "next-intl";
import FilterTag from "@/components/ui/FilterTag";
import IconButton from "@/components/ui/Button/IconButton";
import {SortIcon} from "@/components/Icons";
import {iMedia} from "@/types/media";
import TextButton from "@/components/ui/Button/TextButton";
import useAuth from "@/contexts/AuthContext";
import MediaCardList from "@/app/search/MediaCardList";
import {iSort, tSort} from "@/types/utils";
import SmallText from "@/components/ui/SmallText";

/** The genres when the API sorts and filters the medias: they are displayed as they are received. */
export interface iApiFilter {
    genres: iGenre[]
    setGenres: Dispatch<SetStateAction<iGenre[]>>
    onReset: () => void
}

/** The last column, instead of the button to watch: the dates of the list. The medias are sorted by date when `sort` has no type. */
export interface iDateColumn<T> {
    label: string
    onSort: (side: boolean) => void
    getDate: (media: T) => ReactNode
}

/** Other ratings than the one of TMDB: one title for each, to sort by it. */
export interface iRatingColumn<T> {
    titles: {label: string, sort: tSort}[]
    getContent: (media: T) => ReactNode
}

/** A column between the rating and the last one, hidden on the small screens: `from` is the first size where it's displayed. */
export interface iExtraColumn<T> {
    label: string
    from: "md"
    getContent: (media: T) => ReactNode
}

export const EXTRA_CELL_CLASS = {md: "*:hidden md:*:block"};
const EXTRA_WIDTH_CLASS = {md: "w-0 md:w-24"};

export default function MediasList<T extends iMedia>({mediaSets, sort, changeSort, genre, onFilterEmptyChange, apiFilter, getDetails, dateColumn, extraColumns = [], ratingColumn, isFaded} : {extraColumns?: iExtraColumn<T>[], ratingColumn?: iRatingColumn<T>, dateColumn?: iDateColumn<T>, isFaded?: (media: T) => boolean, mediaSets?: T[], getDetails?: (media: T) => ReactNode, sort: iSort, changeSort: (type: tSort, side: boolean) => void, genre?: iGenre, onFilterEmptyChange?: (empty: boolean) => void, apiFilter?: iApiFilter}) {
    const {openModal} = useModal();
    const {user} = useAuth();
    const [localGenres, setLocalGenres] = useState<iGenre[]>(genre === undefined ? [] : [genre])
    const filterGenre = apiFilter?.genres ?? localGenres;
    const setFilterGenre = apiFilter?.setGenres ?? setLocalGenres;
    const t = useTranslations("search");

    const sortOptions: {type: tSort, label: string}[] = [
        {type: "title", label: t("sort.title")},
        {type: "year", label: t("sort.year")},
        {type: "genre", label: t("sort.genre")},
        {type: "grade", label: t("sort.rating")},
    ];

    let sortedMedias = mediaSets && [...mediaSets];
    if (sortedMedias && !apiFilter) {
        if (sort.type === "grade")
            sortedMedias.sort((a, b) => a.rating - b.rating);
        else if (sort.type === "year")
            sortedMedias.sort((a, b) => parseInt(a.year) - parseInt(b.year));
        else if (sort.type === "title")
            sortedMedias.sort((a, b) => b.title.localeCompare(a.title));

        if (sort.type && sort.side)
            sortedMedias.reverse();

        if (filterGenre.length > 0)
            sortedMedias = sortedMedias.filter(m => {
                for (let i = 0; i < filterGenre.length; i++) {
                    if (m.genres && !m.genres.includes(filterGenre[i].id))
                        return false;
                }
                return true;
            })
    }


    // the genres are filtered on the loaded pages only: the search stops loading more when none match
    const filterEmpty = !apiFilter && filterGenre.length > 0 && !!sortedMedias && sortedMedias.length === 0;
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

    const dateHeader = dateColumn && <IconButton accent={true} className="gap-1 flex items-center whitespace-nowrap font-normal text-xs sm:text-base" onClick={() => dateColumn.onSort(sort.type ? true : !sort.side)}>
        {dateColumn.label} {!sort.type && <SortIcon sideUp={sort.side} color="current"/>}
    </IconButton>;

    const classNames = ["sm:pl-3", "", "*:hidden lg:*:flex", "*:hidden sm:*:flex"]

    return (<div>
        {/* the column of the genres is hidden on the small screens: the active filter stays visible, and can be removed */}
        {!apiFilter && filterGenre.length > 0 && <div className="lg:hidden mb-3"><SelectedGenre genres={filterGenre} deleteGenre={deleteGenre} openGenreModal={openGenreModal}/></div>}
        <table className="table-fixed w-full overflow-hidden">
            <colgroup>
                <col className="w-30 sm:w-55 xl:w-80" />
                <col />
                <col className="w-0" />
                <col className="w-0 lg:w-1/5" />
                <col className={ratingColumn && ratingColumn.titles.length > 1 ? "w-0 sm:w-20 md:w-40" : "w-0 sm:w-14 md:w-32"} />
                {extraColumns.map(({label, from}) => <col key={label} className={EXTRA_WIDTH_CLASS[from]} />)}
                <col className="w-0 sm:w-34 xl:w-44" />
            </colgroup>

            <thead>
            <tr className="text-left align-top">
                {/* the last column is hidden on the small screens */}
                <th className="px-2 sm:*:hidden">{dateHeader}</th>
                {sortOptions.map((sortOption, i) =>
                    sortOption.type === "grade" && ratingColumn ? <th key={sortOption.type} className={classNames[i]}>
                        {ratingColumn.titles.map(({label, sort: type}) => <IconButton key={type} accent={true} title={label} className="gap-1 flex items-center max-w-full font-normal text-xs md:text-base" onClick={() => handleSort(type)}>
                            <span className="truncate">{label}</span> {type === sort.type && <SortIcon sideUp={sort.side} color="current"/>}
                        </IconButton>)}
                    </th> : <th key={sortOption.type} className={classNames[i]}>
                        <IconButton accent={true} className={`relative gap-1 flex items-center capitalize whitespace-nowrap font-normal text-xs sm:text-base ${sortOption.type === "year" ? " -left-14 sm:-left-20 md:-left-30 xl:-left-45 2xl:-left-80" : ""}`}
                                onClick={() => handleSort(sortOption.type)}>
                            {sortOption.label} {sortOption.type === sort.type && <SortIcon sideUp={sort.side} color="current"/>}
                        </IconButton>
                        {sortOption.type === "genre" && <SelectedGenre genres={filterGenre} deleteGenre={deleteGenre} openGenreModal={openGenreModal}/>}
                    </th>
                )}
                {extraColumns.map(({label, from}) => <th key={label} className={EXTRA_CELL_CLASS[from]}><span className="font-normal text-base whitespace-nowrap">{label}</span></th>)}
                <th className="*:hidden sm:*:flex sm:*:ml-auto">{dateHeader}</th>
            </tr>
            </thead>
            <tbody className="divide-gray divide-y">
            {sortedMedias ?
                sortedMedias.map((media) => (<MediaCardList key={`${media.type}-${media.id}`} media={media} setFilterGenre={setFilterGenre} user={user} details={getDetails?.(media)}
                    date={dateColumn?.getDate(media)} rating={ratingColumn?.getContent(media)} extras={extraColumns.map(({from, getContent}) => ({from, content: getContent(media)}))} faded={isFaded?.(media)}/>)) :
                [...Array(6)].map((_, i) => (<MediaCardList key={i} setFilterGenre={setFilterGenre} date={dateColumn && null} extras={extraColumns.map(({from}) => ({from, content: null}))}/>))
            }
            </tbody>
        </table>
        {(sortedMedias && sortedMedias.length === 0) &&
            <div className="flex gap-2 items-center justify-center">
                <SmallText className="font-light" italic={false}>{t("noResults")}.</SmallText>
                <TextButton className="italic py-4 hover:text-accent" onClick={() => apiFilter ? apiFilter.onReset() : deleteGenre(filterGenre)}>{t("noResultsResetFilter")}</TextButton>
            </div>}
    </div>);
}

function SelectedGenre({genres, deleteGenre, openGenreModal}: {genres: iGenre[], deleteGenre:(genre: iGenre[]) => void, openGenreModal: () => void}) {
    const showGenres = genres.slice(0, 2);
    const t = useTranslations("search");

    return (<div className="flex gap-2">
        {showGenres.map((genre, index) => <FilterTag key={index} onClick={openGenreModal} onRemove={() => deleteGenre([genre])}>{genre.name}</FilterTag>)}
        {genres.length > 2 && <FilterTag onClick={openGenreModal} onRemove={() => deleteGenre(genres.slice(2))}>{t("selectedGenres.more", {count: genres.length - 2})}</FilterTag>}
    </div>);
}
