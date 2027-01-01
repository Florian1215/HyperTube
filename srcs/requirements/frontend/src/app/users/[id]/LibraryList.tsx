import {ReactNode, useCallback, useEffect, useEffectEvent, useMemo, useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import useAuth from "@/contexts/AuthContext";
import {iLibraryFilters, tLibrary, useUserLibrary} from "@/services/users.service";
import {iUser} from "@/types/user";
import {iLibraryMedia} from "@/types/media";
import {iGenre} from "@/types/genre";
import {iSort, MEDIA_TYPES, tMedia} from "@/types/utils";
import {GAP} from "@/utils/spacing";
import LibraryEpisodes from "@/app/users/[id]/LibraryEpisodes";
import LibraryDate from "@/app/users/[id]/LibraryDate";
import Rating from "@/components/Rating";
import MediasList from "@/app/search/MediasList";
import {FilterIcon, HeartIcon, RightIcon} from "@/components/Icons";
import Stars, {getStarsText} from "@/components/Stars";
import LoadingText from "@/components/LoadingText";
import CloseButton from "@/components/ui/Button/CloseButton";
import IconButton from "@/components/ui/Button/IconButton";
import RadioButton from "@/components/ui/Button/RadioButton";
import FilterSelect from "@/components/ui/FilterSelect";
import MultiSelect from "@/components/ui/MultiSelect";
import InfiniteScroll from "@/components/ui/InfiniteScroll";

const NO_FILTERS: iLibraryFilters = {year: "", rating: "", language: "", viewed: "", liked: "", user_rating: ""};
const RATINGS = ["9", "8", "7", "6", "5"];
const USER_RATINGS = ["5", "4.5", "4", "3.5", "3", "2.5", "2", "1.5", "1", "0.5"];
type tRatingSource = "general" | "user" | "owner";
const RATING_SORTS = {general: "grade", user: "user_rating", owner: "owner_rating"} as const;
const DEFAULT_SORT: iSort = {side: true};

export function LibraryPreload({user, list, type, maxWait, onReady}: {user: iUser, list: tLibrary, type?: tMedia, maxWait: number, onReady: () => void}) {
    const {data, isError} = useUserLibrary(user.id, list, {search: "", type, genres: [], sort: DEFAULT_SORT, ...NO_FILTERS});
    const ready = !!data || isError;
    const onReadyEvent = useEffectEvent(onReady);

    useEffect(() => {
        const timer = setTimeout(() => onReadyEvent(), ready ? 0 : maxWait);
        return () => clearTimeout(timer);
    }, [ready, maxWait]);

    return null;
}

export default function LibraryList({user, list, type, viewButtons}: {user: iUser, list: tLibrary, type?: tMedia, viewButtons: ReactNode}) {
    const t = useTranslations("search");
    const tProfile = useTranslations("profile");
    const tLibrary = useTranslations("profile.library");
    const {user: authUser} = useAuth();
    const locale = useLocale();
    const [search, setSearch] = useState("");
    const [filterType, setFilterType] = useState<tMedia>();
    const [genres, setGenres] = useState<iGenre[]>([]);
    const [filters, setFilters] = useState(NO_FILTERS);
    const {year} = filters;
    const setFilter = (name: keyof iLibraryFilters, value: string) => setFilters((prev) => ({...prev, [name]: value}));
    const [fadeWatched, setFadeWatched] = useState(() => typeof window !== "undefined" && localStorage.getItem("fadeWatched") === "true");
    const [openedSeries, setOpenedSeries] = useState<string[]>([]);
    const hasEpisodes = type === "series" && list === "history";
    const [sort, setSort] = useState<iSort>(DEFAULT_SORT);
    const [chosenSources, setChosenSources] = useState<tRatingSource[]>();
    const {data, isError, isPlaceholderData, hasNextPage, isFetchingNextPage, fetchNextPage} = useUserLibrary(user.id, list, {search, type: type ?? filterType, genres: genres.map((genre) => genre.id), sort, ...filters});
    const medias = useMemo(() => {
        const byId = new Map(data?.pages.flatMap((page) => page.results).map((media) => [`${media.type}-${media.id}`, media]));
        return data && [...byId.values()];
    }, [data]);
    const loadMore = useCallback(() => void fetchNextPage({cancelRefetch: false}), [fetchNextPage]);
    const placeholder = type ? t(`${type}SearchPlaceholder`) : tProfile("watchlistSearchPlaceholder");
    const isSelf = authUser?.id === user.id;
    const canFade = !!authUser && !(isSelf && list === "history");
    const isFiltered = !!filterType || genres.length > 0 || Object.values(filters).some(Boolean);

    const years = data?.pages[0].years ?? [];
    const chosenDecade = year && `${year.slice(0, 3)}0`;
    const decades = [...new Set([...years.map((value) => `${value.slice(0, 3)}0`), ...(chosenDecade ? [chosenDecade] : [])])].sort().reverse();
    const getDecadeYears = (decade: string) => [...new Set([...years, ...(/^\d{4}$/.test(year) ? [year] : [])])].filter((value) => value.startsWith(decade.slice(0, 3))).sort().reverse();

    const resetFilters = () => {
        setFilterType(undefined);
        setGenres([]);
        setFilters(NO_FILTERS);
    };
    const languageNames = new Intl.DisplayNames(locale, {type: "language"});
    const getLanguageName = (code: string) => languageNames.of(code === "cn" ? "yue" : code) ?? code;
    const withChosen = (values: string[], chosen: string) => !chosen || values.includes(chosen) ? values : [...values, chosen];
    const languages = withChosen(data?.pages[0].languages ?? [], filters.language).map((code) => ({code, name: getLanguageName(code)})).sort((a, b) => a.name.localeCompare(b.name));
    const viewedYears = withChosen((data?.pages[0].viewed_years ?? []).map(String), filters.viewed);
    const toggleFade = () => {
        localStorage.setItem("fadeWatched", String(!fadeWatched));
        setFadeWatched(!fadeWatched);
    };

    const getEpisodes = (media: iLibraryMedia) => `${media.watched_episodes ?? 0}/${media.number_of_episodes ?? "?"}`;
    const toggleEpisodes = (id: string) => setOpenedSeries((opened) => opened.includes(id) ? opened.filter((other) => other !== id) : [...opened, id]);
    const renderEpisodesButton = (media: iLibraryMedia, text: string) => <EpisodesButton opened={openedSeries.includes(media.id)} onClick={() => toggleEpisodes(media.id)}>{text}</EpisodesButton>;
    const hasLetterboxd = !!data?.pages[0].has_letterboxd;
    const canFilterByRating = isSelf && list === "history" && hasLetterboxd;

    const hasRatings = {general: true, user: !!data?.pages[0].has_user_ratings, owner: !!data?.pages[0].has_owner_ratings};
    const ratingSources: tRatingSource[] = isSelf ? ["general", "user"] : authUser ? ["general", "user", "owner"] : ["general", "owner"];
    const ratingLabels = {general: tLibrary("generalRating"), user: tLibrary("yourRating"), owner: tLibrary("ownerRating", {username: user.username})};
    const defaultSource: tRatingSource = isSelf ? "user" : "owner";
    const displayedSources = [chosenSources ?? [], [defaultSource], ["general" as const]].map((sources) => sources.filter((source) => hasRatings[source])).find((sources) => sources.length > 0) ?? [];
    const severalRatings = displayedSources.length > 1;
    const sortedSource = displayedSources.find((source) => sort.type === RATING_SORTS[source]) ?? displayedSources[0];
    const changeRatingSources = (sources: tRatingSource[]) => {
        setChosenSources(sources);
        if (displayedSources.some((source) => sort.type === RATING_SORTS[source]) && !sources.some((source) => sort.type === RATING_SORTS[source]))
            setSort({...sort, type: RATING_SORTS[sources[0]]});
    };
    const getSourceRating = (media: iLibraryMedia, source: tRatingSource) => source === "general" ? <Rating media={media} starsClassName="sm:hidden md:block"/> :
        <GivenRating rating={source === "user" ? media.user_rating : media.owner_rating} liked={source === "user" && media.liked} withNumber={severalRatings}/>;
    const hasGivenRating = (media: iLibraryMedia, source: tRatingSource) => source === "general" || (source === "user" ? media.user_rating !== null || media.liked : media.owner_rating !== null);
    const getRating = (media: iLibraryMedia) => (severalRatings || hasGivenRating(media, displayedSources[0])) &&
        <div className="flex flex-col gap-1.5 min-w-0">{displayedSources.map((source) => <div key={source} className="min-w-0 max-w-full">
            <p className="truncate text-xs text-gray">{ratingLabels[source]}</p>
            {getSourceRating(media, source)}
        </div>)}</div>;

    return (<div className={`flex flex-col ${GAP}`}>
        <div className="relative z-10 bg-dwhite shadow-[-1.5rem_0_0_var(--color-dwhite)] flex items-center gap-4 border-b focus-within:border-b-2">
            <div className="relative flex flex-1 min-w-0 items-center animate-fade-in">
                <input type="search" aria-label={placeholder} placeholder={placeholder} value={search} onChange={(e) => setSearch(e.target.value)}
                       className="w-full pr-10 text-4xl md:text-5xl xl:text-6xl font-condensed uppercase"/>
                <CloseButton className="absolute right-2 z-20" disabled={search.length === 0} onClickAction={() => setSearch("")}/>
            </div>
            {viewButtons}
        </div>
        <div data-view="library" className={`flex flex-col ${GAP}`}><div className="flex flex-wrap items-center gap-2 sm:gap-4">
            {!type && [undefined, ...MEDIA_TYPES].map((value) =>
                <RadioButton key={value ?? "all"} selected={filterType === value} onClick={() => setFilterType(value)}>{value ? t(value) : tProfile("all")}</RadioButton>)}
            {isFiltered ? <IconButton accent={true} title={tLibrary("resetFilters")} onClick={resetFilters}><FilterIcon color="current" filled={true}/></IconButton> :
                <span aria-hidden={true} className="text-gray"><FilterIcon color="current"/></span>}
            <FilterSelect label={tLibrary("year")} value={year} onChange={(value) => setFilter("year", value)} active={!!year}>
                <option value="">{tLibrary("anyYear")}</option>
                {decades.map((decade) => <optgroup key={decade} label={decade}>
                    <option value={`${decade}s`}>{tLibrary("decade", {decade})}</option>
                    {getDecadeYears(decade).map((value) => <option key={value} value={value}>{value}</option>)}
                </optgroup>)}
            </FilterSelect>
            <MultiSelect label={tLibrary("displayedRating")} text={severalRatings ? tLibrary("severalRatings", {count: displayedSources.length}) : ratingLabels[displayedSources[0]]}
                         options={ratingSources.map((source) => ({value: source, label: ratingLabels[source], disabled: !hasRatings[source]}))} values={displayedSources} onChange={changeRatingSources}/>
            <FilterSelect label={tLibrary("rating")} value={filters.rating} onChange={(value) => setFilter("rating", value)} active={!!filters.rating}>
                <option value="">{tLibrary("anyRating")}</option>
                {RATINGS.map((rating) => <option key={rating} value={rating}>{tLibrary("minRating", {rating: getStarsText(Number(rating) / 2)})}</option>)}
            </FilterSelect>
            {canFilterByRating && <FilterSelect label={tLibrary("yourRating")} value={filters.user_rating} onChange={(value) => setFilter("user_rating", value)} active={!!filters.user_rating}>
                <option value="">{tLibrary("anyUserRating")}</option>
                {USER_RATINGS.map((rating) => <option key={rating} value={rating}>{getStarsText(Number(rating))}</option>)}
                <option value="none">{tLibrary("notRated")}</option>
            </FilterSelect>}
            <FilterSelect label={tLibrary("language")} value={filters.language} onChange={(value) => setFilter("language", value)} active={!!filters.language}>
                <option value="">{tLibrary("anyLanguage")}</option>
                {languages.map(({code, name}) => <option key={code} value={code}>{name}</option>)}
            </FilterSelect>
            {list === "history" && <FilterSelect label={tLibrary("viewedYear")} value={filters.viewed} onChange={(value) => setFilter("viewed", value)} active={!!filters.viewed}>
                <option value="">{tLibrary("anyViewedYear")}</option>
                {viewedYears.map((value) => <option key={value} value={value}>{tLibrary("viewedIn", {year: value})}</option>)}
            </FilterSelect>}
            {hasLetterboxd && <RadioButton selected={!!filters.liked} onClick={() => setFilter("liked", filters.liked ? "" : "1")}>{tLibrary("likedOnly")}</RadioButton>}
            {canFade && <RadioButton selected={fadeWatched} onClick={toggleFade}>{tLibrary("fadeWatched")}</RadioButton>}
            {data && <span aria-live="polite" className="ml-auto text-xs sm:text-sm text-gray">{tLibrary("count", {count: data.pages[0].count})}</span>}
        </div>
        <InfiniteScroll hasMore={!isError && !isPlaceholderData && !!hasNextPage} loading={isFetchingNextPage} onLoadMore={loadMore} loader={<LoadingText/>}>
            <MediasList mediaSets={isError ? medias ?? [] : medias} sort={sort} changeSort={(type, side) => setSort({type, side})} apiFilter={{genres, setGenres, onReset: () => {
                            setSearch("");
                            resetFilters();
                        }}}
                        isFaded={(media) => canFade && fadeWatched && media.viewer_watched}
                        dateColumn={{label: tLibrary(`dateColumn.${list}`), onSort: (side) => setSort({side}), getDate: (media) => <LibraryDate media={media} list={list}/>}}
                        ratingColumn={{label: severalRatings ? tLibrary("rating") : ratingLabels[displayedSources[0]], sort: RATING_SORTS[sortedSource], getContent: getRating}}
                        extraColumns={hasEpisodes ? [{label: tLibrary("episodes"), from: "md", getContent: (media) => <div className="font-medium">{renderEpisodesButton(media, getEpisodes(media))}</div>}] : []}
                        getExpanded={hasEpisodes ? (media) => <LibraryEpisodes user={user} media={media} opened={openedSeries.includes(media.id)}/> : undefined}
                        getDetails={(media) => <>
                            {hasEpisodes && <div className="md:hidden mt-1 text-xs sm:text-sm text-gray">{renderEpisodesButton(media, tLibrary("watchedEpisodes", {episodes: getEpisodes(media)}))}</div>}
                            <div className="sm:hidden mt-1 text-xs">{getRating(media)}</div>
                            <div className="sm:hidden mt-1"><LibraryDate media={media} list={list}/></div>
                        </>}/>
        </InfiniteScroll></div>
    </div>);
}

function EpisodesButton({children, opened, onClick}: {children: string, opened: boolean, onClick: () => void}) {
    const t = useTranslations("profile.library");

    return (<button type="button" title={t("showEpisodes")} aria-expanded={opened} onClick={onClick} className="flex items-center gap-2 py-1 transition-colors hover:text-accent">
        {children}
        <span className={`transition-transform duration-300 motion-reduce:transition-none ${opened ? "-rotate-90" : "rotate-90"}`}><RightIcon color="current" size={10}/></span>
    </button>);
}

function GivenRating({rating, liked=false, withNumber=false}: {rating: number | null, liked?: boolean, withNumber?: boolean}) {
    const t = useTranslations("media");
    const locale = useLocale();

    if (rating === null && !liked && !withNumber)
        return null;
    return (<div className={`flex items-center ${withNumber ? "gap-1.5" : "gap-1 md:gap-2"}`}>
        {(withNumber || rating !== null) && <span className={`font-medium tracking-widest text-dblack ${withNumber ? "w-7 shrink-0" : "hidden sm:block md:hidden"}`}>{rating?.toLocaleString(locale, {minimumFractionDigits: 1}) ?? "–"}</span>}
        <div className="md:min-w-19.5 empty:hidden md:empty:block sm:max-md:hidden">{rating !== null && <Stars rating={rating}/>}</div>
        {liked && <span title={t("liked")}><HeartIcon color="red" filled={true}/></span>}
    </div>);
}
