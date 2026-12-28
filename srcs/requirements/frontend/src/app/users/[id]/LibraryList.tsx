import {ReactNode, useCallback, useEffect, useEffectEvent, useMemo, useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import useAuth from "@/contexts/AuthContext";
import {iLibraryFilters, tLibrary, useUserLibrary} from "@/services/users.service";
import {iUser} from "@/types/user";
import {iLibraryMedia} from "@/types/media";
import {iGenre} from "@/types/genre";
import {iSort, MEDIA_TYPES, tMedia} from "@/types/utils";
import {GAP} from "@/utils/spacing";
import LibraryDate from "@/app/users/[id]/LibraryDate";
import Rating from "@/components/Rating";
import MediasList from "@/app/search/MediasList";
import {FilterIcon, HeartIcon} from "@/components/Icons";
import Stars, {getStarsText} from "@/components/Stars";
import LoadingText from "@/components/LoadingText";
import CloseButton from "@/components/ui/Button/CloseButton";
import IconButton from "@/components/ui/Button/IconButton";
import RadioButton from "@/components/ui/Button/RadioButton";
import FilterSelect from "@/components/ui/FilterSelect";
import MultiSelect from "@/components/ui/MultiSelect";
import InfiniteScroll from "@/components/ui/InfiniteScroll";

const NO_FILTERS: iLibraryFilters = {year: "", rating: "", language: "", viewed: "", liked: "", user_rating: ""};
// out of 10, displayed out of 5
const RATINGS = ["9", "8", "7", "6", "5"];
const USER_RATINGS = ["5", "4.5", "4", "3.5", "3", "2.5", "2", "1.5", "1", "0.5"];
/** Whose rating is displayed: TMDB, the user who is looking at the list, or the user of the list. */
type tRatingSource = "general" | "user" | "owner";
const RATING_SORTS = {general: "grade", user: "user_rating", owner: "owner_rating"} as const;
const DEFAULT_SORT: iSort = {side: true};

/** Loads the list before it's displayed, as it is when it opens. Given up after `maxWait` (ms): the list then shows its own loading. */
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

/** A list of the user to search, filter and sort. Without `type`, the movies and the series are together and can be filtered. */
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
    // kept for all the lists, like the view of the search. Only rendered in the browser, once the user is loaded
    const [fadeWatched, setFadeWatched] = useState(() => typeof window !== "undefined" && localStorage.getItem("fadeWatched") === "true");
    const [sort, setSort] = useState<iSort>(DEFAULT_SORT);
    const [chosenSources, setChosenSources] = useState<tRatingSource[]>();
    const {data, isError, isPlaceholderData, hasNextPage, isFetchingNextPage, fetchNextPage} = useUserLibrary(user.id, list, {search, type: type ?? filterType, genres: genres.map((genre) => genre.id), sort, ...filters});
    const medias = useMemo(() => {
        // a media can be on two pages when the list changed between them
        const byId = new Map(data?.pages.flatMap((page) => page.results).map((media) => [`${media.type}-${media.id}`, media]));
        return data && [...byId.values()];
    }, [data]);
    const loadMore = useCallback(() => void fetchNextPage({cancelRefetch: false}), [fetchNextPage]);
    const placeholder = type ? t(`${type}SearchPlaceholder`) : tProfile("watchlistSearchPlaceholder");
    const isSelf = authUser?.id === user.id;
    // in their own history, they watched everything
    const canFade = !!authUser && !(isSelf && list === "history");
    // the search has its own button to be cleared
    const isFiltered = !!filterType || genres.length > 0 || Object.values(filters).some(Boolean);

    const years = data?.pages[0].years ?? [];
    // the chosen year stays in the options when the other type has no media of this year
    const chosenDecade = year && `${year.slice(0, 3)}0`;
    const decades = [...new Set([...years.map((value) => `${value.slice(0, 3)}0`), ...(chosenDecade ? [chosenDecade] : [])])].sort().reverse();
    const getDecadeYears = (decade: string) => [...new Set([...years, ...(/^\d{4}$/.test(year) ? [year] : [])])].filter((value) => value.startsWith(decade.slice(0, 3))).sort().reverse();

    const resetFilters = () => {
        setFilterType(undefined);
        setGenres([]);
        setFilters(NO_FILTERS);
    };
    const languageNames = new Intl.DisplayNames(locale, {type: "language"});
    // "cn" is the code of TMDB for the Cantonese
    const getLanguageName = (code: string) => languageNames.of(code === "cn" ? "yue" : code) ?? code;
    // the chosen value stays in the options when the other type has no media with it
    const withChosen = (values: string[], chosen: string) => !chosen || values.includes(chosen) ? values : [...values, chosen];
    const languages = withChosen(data?.pages[0].languages ?? [], filters.language).map((code) => ({code, name: getLanguageName(code)})).sort((a, b) => a.name.localeCompare(b.name));
    const viewedYears = withChosen((data?.pages[0].viewed_years ?? []).map(String), filters.viewed);
    const toggleFade = () => {
        localStorage.setItem("fadeWatched", String(!fadeWatched));
        setFadeWatched(!fadeWatched);
    };

    const getEpisodes = (media: iLibraryMedia) => `${media.watched_episodes ?? 0}/${media.number_of_episodes ?? "?"}`;
    const hasEpisodes = type === "series" && list === "history";
    // the likes and the ratings come from Letterboxd
    const hasLetterboxd = !!data?.pages[0].has_letterboxd;
    const canFilterByRating = isSelf && list === "history" && hasLetterboxd;

    // in their own list, the user of the list is the one who is looking at it
    const hasRatings = {general: true, user: !!data?.pages[0].has_user_ratings, owner: !!data?.pages[0].has_owner_ratings};
    const ratingSources: tRatingSource[] = isSelf ? ["general", "user"] : authUser ? ["general", "user", "owner"] : ["general", "owner"];
    const ratingLabels = {general: tLibrary("generalRating"), user: tLibrary("yourRating"), owner: tLibrary("ownerRating", {username: user.username})};
    const defaultSource: tRatingSource = isSelf ? "user" : "owner";
    // a source without any rating in this list is not displayed, even when it was chosen for the other type
    const displayedSources = [chosenSources ?? [], [defaultSource], ["general" as const]].map((sources) => sources.filter((source) => hasRatings[source])).find((sources) => sources.length > 0) ?? [];
    const severalRatings = displayedSources.length > 1;
    // the title sorts by the rating already used among the displayed ones, or by the first one
    const sortedSource = displayedSources.find((source) => sort.type === RATING_SORTS[source]) ?? displayedSources[0];
    const changeRatingSources = (sources: tRatingSource[]) => {
        setChosenSources(sources);
        // still sorted by a rating that is displayed
        if (displayedSources.some((source) => sort.type === RATING_SORTS[source]) && !sources.some((source) => sort.type === RATING_SORTS[source]))
            setSort({...sort, type: RATING_SORTS[sources[0]]});
    };
    const getSourceRating = (media: iLibraryMedia, source: tRatingSource) => source === "general" ? <Rating media={media} starsClassName="sm:hidden md:block"/> :
        <GivenRating rating={source === "user" ? media.user_rating : media.owner_rating} liked={source === "user" && media.liked} withNumber={severalRatings}/>;
    const hasGivenRating = (media: iLibraryMedia, source: tRatingSource) => source === "general" || (source === "user" ? media.user_rating !== null || media.liked : media.owner_rating !== null);
    // one under the other, each one with its name. Nothing when the only one displayed is missing
    const getRating = (media: iLibraryMedia) => (severalRatings || hasGivenRating(media, displayedSources[0])) &&
        <div className="flex flex-col gap-1.5 min-w-0">{displayedSources.map((source) => <div key={source} className="min-w-0 max-w-full">
            <p className="truncate text-xs text-gray">{ratingLabels[source]}</p>
            {getSourceRating(media, source)}
        </div>)}</div>;

    return (<div className={`flex flex-col ${GAP}`}>
        {/* the line goes on under the buttons. Above the grid, that slides behind it when the view changes */}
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
            {/* empty and without any action until something is filtered, then it resets the filters */}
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
                        extraColumns={hasEpisodes ? [{label: tLibrary("episodes"), from: "md", getContent: (media) => <span className="font-medium">{getEpisodes(media)}</span>}] : []}
                        getDetails={(media) => <>
                            {hasEpisodes && <p className="md:hidden mt-1 text-xs sm:text-sm text-gray">{tLibrary("watchedEpisodes", {episodes: getEpisodes(media)})}</p>}
                            <div className="sm:hidden mt-1 text-xs">{getRating(media)}</div>
                            <div className="sm:hidden mt-1"><LibraryDate media={media} list={list}/></div>
                        </>}/>
        </InfiniteScroll></div>
    </div>);
}

/** The stars given by a user, and a heart when they liked the media. `withNumber`: like the rating of TMDB, to have their stars aligned, and a dash without any rating. */
function GivenRating({rating, liked=false, withNumber=false}: {rating: number | null, liked?: boolean, withNumber?: boolean}) {
    const t = useTranslations("media");
    const locale = useLocale();

    if (rating === null && !liked && !withNumber)
        return null;
    // on the small tablets, only the number like for the other rating. The hearts are aligned in the column, even without a rating
    return (<div className={`flex items-center ${withNumber ? "gap-1.5" : "gap-1 md:gap-2"}`}>
        {(withNumber || rating !== null) && <span className={`font-medium tracking-widest text-dblack ${withNumber ? "w-7 shrink-0" : "hidden sm:block md:hidden"}`}>{rating?.toLocaleString(locale, {minimumFractionDigits: 1}) ?? "–"}</span>}
        <div className="md:min-w-19.5 empty:hidden md:empty:block sm:max-md:hidden">{rating !== null && <Stars rating={rating}/>}</div>
        {liked && <span title={t("liked")}><HeartIcon color="red" filled={true}/></span>}
    </div>);
}
