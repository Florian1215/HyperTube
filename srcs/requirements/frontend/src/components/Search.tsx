"use client";

import {iGenre} from "@/types/genre";
import React, {useCallback, useEffect, useMemo, useRef, useState} from "react";
import ViewTypeButtons from "@/components/ViewTypeButtons";
import startViewTransition from "@/utils/viewTransition";
import {useLocale, useTranslations} from "next-intl";
import {useDebounce} from "use-debounce";
import useGenres from "@/hooks/useGenres";
import {tLocale} from "@/i18n/routing";
import {SEARCH_CONTINUE, SEARCH_DIRECTSTREAM, SEARCH_FRIENDS, SEARCH_UPCOMING, useInfiniteItems} from "@/services/medias.service";
import {FriendsActivityList, getViewKey} from "@/components/FriendsActivity";
import formatReleaseDate from "@/utils/formatReleaseDate";
import CloseButton from "@/components/ui/Button/CloseButton";
import MediasGrid from "@/components/MediasGrid";
import {GAP, PAGE_PX} from "@/utils/spacing";
import SmallText from "@/components/ui/SmallText";
import {usePathname, useRouter} from "@/i18n/navigation";
import {useSearchParams} from "next/navigation";
import MediasList from "@/app/search/MediasList";
import {iSort, SEARCH_TYPES, tSearch, tSort, tT, tViewType} from "@/types/utils";
import {iMedia, iMediaActivity, iPeople} from "@/types/media";
import RadioButton from "@/components/ui/Button/RadioButton";
import HorizontalScroll from "@/components/ui/HorizontalScroll";
import {useUsersSearch} from "@/services/users.service";
import {usePeopleSearch} from "@/services/people.service";
import PeopleCard from "@/components/PeopleCard";
import {RetryError} from "@/components/LoadError";
import Pagination from "@/components/ui/Pagination";
import InfiniteScroll from "@/components/ui/InfiniteScroll";
import LoadingText from "@/components/LoadingText";
import computeTotalPage from "@/utils/computeTotalPage";
import {iUser} from "@/types/user";
import ProfilePicture from "@/components/ProfilePicture";
import FollowButton from "@/components/FollowButton";
import {UserContextMenu} from "@/components/UserRightClick";
import useAuth from "@/contexts/AuthContext";
import useModal from "@/contexts/ModalContext";
import {Link} from "@/i18n/navigation";

const NO_PARAMS = new URLSearchParams();

// quick search: a symbol key switches the searched type
const TYPE_SHORTCUTS: Record<string, tSearch> = {"!": "movies", "@": "series", "#": "people", "$": "users"};

export default function Search({modal = false}: {modal?: boolean}) {
    const urlParams = useSearchParams();
    const searchParams = modal ? NO_PARAMS : urlParams;
    const router = useRouter();
    const pathname = usePathname();
    const genreId = searchParams.get("genre") as number | null;
    let genre: undefined | iGenre;
    const locale = useLocale() as tLocale;
    const {data} = useGenres(locale);
    if (genreId && data)
        genre = data.genres.find(e => e.id == genreId);
    const mostRated = searchParams.get("sort");
    const query = searchParams.get("q");
    const type = searchParams.get("type");
    const [searchValue, setSearchValue] = useState(query ?? "");
    const [viewType, setViewType] = useState<tViewType>("grid");
    const [sort, setSort] = useState<iSort>({type: mostRated ? "grade" : undefined, side: true});
    const [typeSearch, setTypeSearch] = useState<tSearch>(type as tSearch ?? "movies");
    const {user: authUser} = useAuth();
    const {closeSearch, activeModal} = useModal();
    const hasModal = activeModal.type !== null;
    const isUsersSearch = typeSearch === "users";
    const isPeopleSearch = typeSearch === "people";
    const [page, setPage] = useState(1);
    const hasResults = !modal || searchValue.trim().length > 0;
    const {data: mediasPages, error: mediasError, isError, isFetchNextPageError, refetch: refetchMedias, hasNextPage, isFetchingNextPage, fetchNextPage} = useInfiniteItems(typeSearch, searchValue.trim(), hasResults && !isUsersSearch && !isPeopleSearch);
    const medias = useMemo(() => {
        if (!mediasPages)
            return undefined;
        const ids = new Set<string>();
        return mediasPages.pages.flatMap((p) => p.results).filter((m) => {
            // the activity of the friends has a line for each view, not for each media
            const id = "user" in m ? getViewKey(m as iMediaActivity) : `${m.type}-${m.id}`;
            return !ids.has(id) && !!ids.add(id);
        });
    }, [mediasPages]);
    const loadMore = useCallback(() => void fetchNextPage({cancelRefetch: false}), [fetchNextPage]);
    // the genre filter of the list matches nothing: nothing more is loaded, only "no results" is shown
    const [filterEmpty, setFilterEmpty] = useState(false);
    const hasMoreMedias = !isError && !!hasNextPage && !filterEmpty;
    const {data: people, error: peopleError, refetch: refetchPeople} = usePeopleSearch(searchValue.trim(), hasResults && isPeopleSearch, page);
    const {data: users, error: usersError, refetch: refetchUsers} = useUsersSearch(searchValue.trim(), hasResults && isUsersSearch, authUser?.id, page);
    const found = isUsersSearch ? users : people;
    const foundError = isUsersSearch ? usersError : peopleError;
    const [debouncedSearch] = useDebounce(searchValue.trim(), 200);
    const showResults = !modal || (hasResults && debouncedSearch.length > 0);
    const t = useTranslations("search");
    const inputRef = useRef<HTMLInputElement>(null);
    const resultsRef = useRef<HTMLDivElement>(null);
    // the type just chosen, until the URL has it: the results can arrive before
    const chosenType = useRef<tSearch>(null);

    useEffect(() => {
        if (!modal || hasModal)
            return;
        const handleKeyDown = (e: KeyboardEvent) => {
            const shortcut = TYPE_SHORTCUTS[e.key];
            if (shortcut && !e.isComposing && !e.ctrlKey && !e.metaKey) {
                // the symbol switches the type instead of being typed
                e.preventDefault();
                localStorage.setItem("searchType", shortcut);
                setTypeSearch(shortcut);
                setPage(1);
                return;
            }
            if ((e.key !== "Tab" && e.key !== "Enter") || e.isComposing)
                return;
            const hrefs = new Set<string>();
            const links = Array.from(resultsRef.current?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? []).filter((link) => !hrefs.has(link.href) && hrefs.add(link.href));

            if (e.key === "Enter") {
                if (document.activeElement === inputRef.current && links.length > 0) {
                    e.preventDefault();
                    links[0].click();
                }
                return;
            }
            e.preventDefault();
            if (links.length === 0)
                return;
            const index = links.indexOf(document.activeElement as HTMLAnchorElement);
            const step = e.shiftKey ? -1 : 1;
            const next = index === -1 ? (e.shiftKey ? links.length - 1 : 0) : (index + step + links.length) % links.length;
            links[next].focus();
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [modal, hasModal]);

    useEffect(() => {
        const el = inputRef.current;
        if (!el) return;
        // without any scroll to it: it is still above the screen when the animation starts
        el.focus({preventScroll: true});
        el.setSelectionRange(el.value.length, el.value.length);
    }, []);

    useEffect(() => {
        chosenType.current = null;
        const savedViewType = localStorage.getItem("searchViewType") as tViewType;
        const savedSearchType = localStorage.getItem("searchType") as tSearch;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setViewType((genre === undefined && mostRated === null ? (savedViewType ?? "grid") : "list"));
        setTypeSearch(type as tSearch ?? savedSearchType ?? "movies");
    }, [genre, mostRated, type]);

    useEffect(() => {
        if (modal)
            return;
        const q = searchValue.trim();
        const params = new URLSearchParams(searchParams.toString());
        if (q)
            params.set("q", q);
        else
            params.delete("q");
        // the type is only saved in this browser: in the URL, a shared link opens and previews the same search
        const savedType = localStorage.getItem("searchType");
        if (chosenType.current)
            params.set("type", chosenType.current);
        else if (!params.has("type") && savedType && savedType !== "movies")
            params.set("type", savedType);
        router.push(`${pathname}?${params.toString()}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mediasPages?.pages[0], users, people]);

    const handleSearchChange = (e?: React.ChangeEvent<HTMLInputElement>) => {
        const newValue = e?.target.value.toLowerCase() ?? "";
        setSearchValue(newValue);
        setPage(1);
    }
    const handleChangeSearchType = (value: tSearch) => {
        localStorage.setItem("searchType", value);
        setTypeSearch(value);
        setPage(1);
        if (!modal) {
            chosenType.current = value;
            const params = new URLSearchParams(searchParams.toString());
            params.set("type", value);
            router.replace(`${pathname}?${params.toString()}`);
        }
    };
    // the search can be opened above the page of the search
    const viewName = modal ? "search-modal" : "search";
    const handleSetViewType = (value: tViewType) => {
        localStorage.setItem("searchViewType", value);
        if (value !== viewType)
            startViewTransition(viewName, value);
        setViewType(value);
    };
    const changeSort = (type: tSort, side: boolean) => setSort({type, side});

    const searchBar = (<>
        {/* ---------- SEARCH BAR ---------- */}
        <div className="relative flex items-center">
            <input id="search-bar" ref={inputRef} type="search" placeholder={t(typeSearch + "SearchPlaceholder")} value={searchValue} onChange={handleSearchChange} className="z-10 w-full text-5xl md:text-7xl xl:text-8xl 2xl:text-9xl font-condensed uppercase border-b focus:border-b-2" />
            <CloseButton className="absolute right-2 z-20" disabled={!modal && searchValue.length === 0} onClickAction={() => {
                handleSearchChange();
                if (modal)
                    closeSearch();
            }}/>
        </div>
    </>);
    const results = (<>
        {/* ---------- Filter ---------- */}
        <div className="flex justify-between gap-4">
            <div className="min-w-0">
                <HorizontalScroll className="gap-2 sm:gap-4">
                    {SEARCH_TYPES.map((type) => <RadioButton key={type} selected={typeSearch === type} onClick={() => handleChangeSearchType(type)}>{t(type)}</RadioButton>)}
                </HorizontalScroll>
            </div>
            {
                showResults && (typeSearch === "movies" || typeSearch === "series") && debouncedSearch !== SEARCH_UPCOMING && debouncedSearch !== SEARCH_FRIENDS &&
                <ViewTypeButtons viewType={viewType} onChange={handleSetViewType}/>
            }
        </div>

        {showResults && (isUsersSearch || isPeopleSearch) && <Pagination currentIndex={page} onClick={setPage} totalPage={computeTotalPage(found)} variableMT={true}>
            <div ref={resultsRef} data-search-results>
            {foundError && !found ? <RetryError error={foundError} retryAction={() => void (isUsersSearch ? refetchUsers() : refetchPeople())}/> :
                isUsersSearch ?
                <UsersResults t={t} users={users?.results}/> :
                <PeopleResults t={t} people={people?.results}/>
            }
            </div>
        </Pagination>}
        {showResults && !isUsersSearch && !isPeopleSearch && <InfiniteScroll hasMore={hasMoreMedias} loading={isFetchingNextPage && !filterEmpty} onLoadMore={loadMore}
                loader={viewType === "grid" && debouncedSearch !== SEARCH_FRIENDS ? <MediasGrid className="mt-4 xl:mt-6"/> : <LoadingText/>}>
            <div ref={resultsRef} data-search-results>
                {/* the medias already loaded stay when the next section fails */}
                {(medias || !mediasError) && <div key={viewType} data-view={viewName}><Results t={t} medias={medias} search={debouncedSearch} viewType={viewType} sort={sort} changeSort={changeSort} genre={genre} hasMore={hasMoreMedias} onFilterEmptyChange={setFilterEmpty}/></div>}
                {mediasError && !isFetchingNextPage && <RetryError error={mediasError} retryAction={() => isFetchNextPageError ? loadMore() : void refetchMedias()}/>}
            </div>
        </InfiniteScroll>}
    </>);

    if (modal)
        return (<>
            <div className="bg-dwhite shrink-0 pr-(--scrollbar-width) animate-search-down">
                <div className={`${PAGE_PX} pb-4 xl:pb-6`}>
                    {searchBar}
                </div>
            </div>
            <div data-search-background="" className={`dark-mode flex-1 min-h-0 overflow-x-hidden overflow-y-auto animate-search-results-in [scrollbar-gutter:stable] overscroll-contain flex flex-col ${GAP} ${PAGE_PX} py-4 xl:py-6`}>
                {results}
            </div>
        </>);

    return (<div className={`flex flex-col ${GAP} ${PAGE_PX} pb-4 xl:pb-6`}>
        {searchBar}
        {results}
    </div>);
}

function UsersResults({t, users}: {t: tT, users?: iUser[]}) {
    if (users && users.length === 0)
        return (<SmallText>{t("noUsers")}</SmallText>);

    return (<div className="divide-gray divide-y">
        {users?.map((user) => (
            <UserContextMenu key={user.id} user={user}><div className="flex items-center p-3 hover:bg-dwhite-light rounded-media">
                <Link href={`/users/${user.id}`} className="flex flex-1 items-center gap-4">
                    <ProfilePicture user={user}/>
                    <span className="text-bold truncate text-dblack">{user.username}</span>
                </Link>
                <FollowButton user={user}/>
            </div></UserContextMenu>
        ))}
    </div>);
}

function PeopleResults({t, people}: {t: tT, people?: iPeople[]}) {
    if (people && people.length === 0)
        return (<SmallText>{t("noPeople")}</SmallText>);

    return (<div className={`grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 ${GAP}`}>
        {people?.map((p) => <PeopleCard key={p.id} people={p}/>)}
    </div>);
}

function Results({t, medias, search, viewType, sort, changeSort, genre, hasMore, onFilterEmptyChange}: {t: tT, medias?: iMedia[], search: string, viewType: tViewType, sort: iSort, changeSort: (type: tSort, side: boolean) => void, genre: undefined | iGenre, hasMore: boolean, onFilterEmptyChange: (empty: boolean) => void}) {
    const locale = useLocale();

    // the API may have filtered every movie of the first section
    if (medias && medias.length === 0)
        return hasMore ? null : (<SmallText>{t("noResults")}</SmallText>);

    if (search === SEARCH_UPCOMING)
        return (<MediasGrid mediaSets={medias} showEpisode={true} showProgress={false} getLabel={(media) => formatReleaseDate(media, locale)}/>);
    if (search === SEARCH_FRIENDS)
        return (<FriendsActivityList activities={medias as iMediaActivity[] | undefined}/>);
    if (search === SEARCH_CONTINUE)
        return (<MediasGrid mediaSets={medias} showEpisode={true}/>);
    if (search === SEARCH_DIRECTSTREAM)
        return (<MediasGrid mediaSets={medias}/>);

    const today = new Date();
    // the movies with few votes are already filtered by the API, with their runtime
    if (medias)
        medias = medias.filter(m => m.poster_url?.length > 0 && m.backdrop_url?.length > 0 && (m.type === "movies" || m.vote_count > 10 || !m.release_date || new Date(m.release_date) > today));

    // the next sections are loaded while the filtered list is empty
    if (medias && medias.length === 0)
        return hasMore ? null : (<SmallText>{t("noResults")}</SmallText>);

    if (viewType === "grid")
        return (<MediasGrid mediaSets={medias}/>);
    return (<MediasList mediaSets={medias} sort={sort} changeSort={changeSort} genre={genre} onFilterEmptyChange={onFilterEmptyChange}/>);
}
