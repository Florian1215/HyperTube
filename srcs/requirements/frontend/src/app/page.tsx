"use client";

import React, {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {GAP, PAGE_PX} from "@/utils/spacing";
import {HypertubeLogo} from "@/components/Icons";
import {useLocale, useTranslations} from "next-intl";
import Colors from "@/components/Colors";
import useAuth from "@/contexts/AuthContext";
import useResponsiveSize from "@/hooks/useResponsiveSize";
import {SEARCH_CONTINUE, SEARCH_DIRECTSTREAM, SEARCH_FRIENDS, SEARCH_UPCOMING, useItems} from "@/services/medias.service";
import formatReleaseDate from "@/utils/formatReleaseDate";
import GenreTags from "@/components/GenreTags";
import {FriendActivityCard, getActivityKey, groupActivities} from "@/components/FriendsActivity";
import MediasGrid from "@/components/MediasGrid";
import useModal from "@/contexts/ModalContext";
import shuffleArray from "@/utils/shuffleArray";
import {useComingSoon, useContinueWatching, useFollowingActivity} from "@/services/users.service";
import {iMedia, iMediaDetails} from "@/types/media";
import {Link} from "@/i18n/navigation";
import MediaHero from "@/components/MediaHero";
import {getMediaPath} from "@/utils/clickedMedia";
import formatURL from "@/utils/formatURL";
import {TitleMedia} from "@/components/Title";
import PageMeta from "@/components/PageMeta";
import {RetryError} from "@/components/LoadError";

const LOGO_HEIGHTS = {xs: 100, md: 200, lg: 250, xl: 300};
/** The same heights, for the server that doesn't know the size of the screen. */
const LOGO_PLACE = "h-25 md:h-50 lg:h-62.5 xl:h-75";

const GENRE_COUNT = 8;
/** 3 genres on the small screens, then 4, 6 and 8. In CSS: they would move the page if their number changed once displayed. */
function getGenreClass(index: number) {
    if (index < 3)
        return "";
    return index < 4 ? "max-md:hidden" : index < 6 ? "max-lg:hidden" : "max-xl:hidden";
}

export default function HomePage() {
    const {user, loading: userLoading} = useAuth();
    const t = useTranslations("home");
    const tMeta = useTranslations("meta");
    const size = useResponsiveSize();
    const heightAnimationLogo = LOGO_HEIGHTS[size];

    const {data: continueWatchingData, isLoading: continueLoading} = useContinueWatching(user?.id);
    const {data: comingSoon} = useComingSoon(user?.id);
    const locale = useLocale();
    const {data: movies, isLoading: moviesLoading, error: moviesError, refetch: refetchMovies} = useItems("movies");
    const {data: series, isLoading: seriesLoading, error: seriesError, refetch: refetchSeries} = useItems("series");
    const shuffledPopular = useMemo(() => {
        const popular = [
            ...filterAlreadyWatch(movies?.results),
            ...filterAlreadyWatch(series?.results),
        ];
        return shuffleArray(popular);
    }, [movies?.results, series?.results]);

    const {data: featuredMovies, isLoading: featuredMoviesLoading} = useItems("movies", "featured");
    const {data: featuredSeries, isLoading: featuredSeriesLoading} = useItems("series", "featured");
    const sortedFeatured = useMemo(() => {
        const featured = [
            ...filterAlreadyWatch(featuredMovies?.results),
            ...filterAlreadyWatch(featuredSeries?.results),
        ] as iMediaDetails[];
        return featured.sort((a, b) => (b.feature_at ?? "").localeCompare(a.feature_at ?? ""));
    }, [featuredMovies?.results, featuredSeries?.results]);

    const {data: mostRatedMovies, isLoading: mostRatedMoviesLoading} = useItems("movies", "top-rated");
    const mostRated = useMemo(() => shuffleArray(filterAlreadyWatch(mostRatedMovies?.results)), [mostRatedMovies?.results]);

    const continueWatching = continueWatchingData?.results ?? [];

    const {data: directStreamMovies} = useItems("movies", SEARCH_DIRECTSTREAM);
    const {data: directStreamSeries} = useItems("series", SEARCH_DIRECTSTREAM);
    const directStream = useMemo(() => [
        ...filterAlreadyWatch(directStreamMovies?.results),
        ...filterAlreadyWatch(directStreamSeries?.results),
    ].sort((a, b) => (b.last_watched_at ?? "").localeCompare(a.last_watched_at ?? "")), [directStreamMovies?.results, directStreamSeries?.results]);

    const {data: friendAct, isLoading: activityLoading} = useFollowingActivity(user?.id);
    const activities = (friendAct?.results ?? []).filter((activity) => activity.backdrop_url);

    // The placeholders keep the place of the sections until it's known which ones are above them: nothing moves while the page loads.
    const featuredLoading = featuredMoviesLoading || featuredSeriesLoading;
    const layoutLoading = userLoading || featuredLoading;
    const layoutKey = `${userLoading}-${featuredLoading}`;
    const popularLoading = layoutLoading || moviesLoading || seriesLoading;
    const mostRatedLoading = layoutLoading || mostRatedMoviesLoading;

    return (<div>
        <PageMeta title={tMeta("home")} description={tMeta("homeDescription")}/>
        <AnimateLogo maxHeight={heightAnimationLogo} />
        {(featuredLoading || sortedFeatured.length > 0) && <SliderHero medias={featuredLoading ? [] : sortedFeatured.slice(0, 5)}/>}
        {/* the genres are chosen in the browser: their line is kept for them */}
        <div className="my-6 md:my-8 min-h-8.5">
            <GenreTags genreCount={GENRE_COUNT} tagClassName={getGenreClass} className="justify-center w-full max-md:flex-nowrap"/>
        </div>

        <div className={`flex flex-col ${GAP} ${PAGE_PX}`}>
            {/* without the popular medias, the page would be empty and say nothing about the error */}
            {moviesError && seriesError && !movies && !series && <RetryError error={moviesError} retryAction={() => {
                void refetchMovies();
                void refetchSeries();
            }}/>}
            {(activities.length > 0 || activityLoading && (!!user?.following_count || !!user?.show_own_activity)) && <Section title={t("friendsActivity")} href={`/search?type=${activities[0]?.type ?? "movies"}&q=${encodeURIComponent(SEARCH_FRIENDS)}`}>
                <div className={`flex ${GAP} overflow-x-auto scrollbar-hide p-3 -m-3`}>
                    {activityLoading && [...Array(4)].map((_, i) => <div key={i} className="shrink-0 w-[78vw] sm:w-80 xl:w-96 aspect-3/2 overflow-hidden border rounded-media"><div className="custom-loading"/></div>)}
                    {groupActivities(activities).map((group) => <FriendActivityCard key={getActivityKey(group[0])} activities={group}/>)}
                </div>
            </Section>}
            {(continueWatching.length > 0 || continueLoading) &&
            <Section title={t("continueWatching")} href={`/search?type=${continueWatching[0]?.type ?? "movies"}&q=${encodeURIComponent(SEARCH_CONTINUE)}`}>
                <MediasGrid mediaSets={continueLoading ? undefined : continueWatching} setLimit={true} showEpisode={true}/>
            </Section>}

            {
                !featuredLoading && sortedFeatured.length > 5 &&
                <Section title={t("featured")} href="/search?type=movies&q=featured">
                    <MediasGrid mediaSets={sortedFeatured.slice(5, 10)} setLimit={true}/>
                </Section>
            }

            {
                (popularLoading || shuffledPopular.length > 0) &&
                <Section key={`popular-${layoutKey}`} title={t("popular")} href={`/search?type=${shuffledPopular[0]?.type ?? "movies"}&q=popular`}>
                    <MediasGrid mediaSets={popularLoading ? undefined : shuffledPopular} setLimit={true}/>
                </Section>
            }

            {(mostRatedLoading || mostRated.length > 0) && <Section key={`most-rated-${layoutKey}`} title={t("mostRated")} href="/search?type=movies&q=top-rated">
                <MediasGrid mediaSets={mostRatedLoading ? undefined : mostRated} setLimit={true}/>
            </Section>}

            {comingSoon && comingSoon.results.length > 0 &&
                <Section title={t("comingSoon")} href={`/search?type=${comingSoon.results[0].type}&q=${encodeURIComponent(SEARCH_UPCOMING)}`}>
                    <MediasGrid mediaSets={comingSoon.results} setLimit={true} showEpisode={true} showProgress={false} getLabel={(media) => formatReleaseDate(media, locale)}/>
                </Section>}

            {directStream.length > 0 && <Section title={t("directStream")} href={`/search?type=${directStream[0].type}&q=${SEARCH_DIRECTSTREAM}`}>
                <MediasGrid mediaSets={directStream} setLimit={true}/>
            </Section>}
        </div>

        <Colors className="mt-4 sm:mt-6" />
    </div>);
}

function Section({children, title, href}: {children: React.ReactNode, title: string, href: string}) {
    return (<section className="flex flex-col">
        <Link className="uppercase font-wide text-lg sm:text-xl font-bold hover:text-accent w-fit py-2 overflow-x-hidden whitespace-nowrap" href={href}>{`${title} >`}</Link>
        {children}
    </section>);
}

function AnimateLogo({maxHeight}: {maxHeight: number}) {
    const {activeModal, searchOpen} = useModal();
    const minHeight = maxHeight / 5;
    const [reduced, setReduced] = useState(0);
    const logoHeight = Math.max(minHeight, maxHeight - reduced);
    const [logoWidth, setLogoWidth] = useState(0);

    useEffect(() => {
        if (activeModal.type !== null || searchOpen)
            return ;
        let virtualScroll = 0;

        const handleWheel = (e: WheelEvent) => {
            const isAtMin = virtualScroll >= (maxHeight - minHeight);
            const isAtTop = window.scrollY === 0;

            if (isAtTop && (!isAtMin || e.deltaY < 0)) {
                e.preventDefault();

                virtualScroll += e.deltaY;
                virtualScroll = Math.max(0, Math.min(virtualScroll, maxHeight - minHeight));
                setReduced(virtualScroll);
            }
        };
        window.addEventListener("wheel", handleWheel, {passive: false});
        return () => {window.removeEventListener("wheel", handleWheel);};
    }, [activeModal, searchOpen, maxHeight, minHeight]);

    useEffect(() => {
        function handleResize() {
            setLogoWidth(window.innerWidth);
        }
        handleResize();
        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
    }, []);

    if (logoWidth === 0)
        return (<div className={`w-full mb-4 ${LOGO_PLACE}`}/>);

    return (<div className="overflow-hidden w-full mb-4">
        <div className="flex gap-8">
            {[...Array(2)].map((_, i) => (
                <HypertubeLogo key={i} className="animate-marquee min-w-full" width={logoWidth} height={logoHeight} />
            ))}
        </div>
    </div>);
}

/** Horizontal distance (px) a touch must travel to count as a swipe. */
const SWIPE_THRESHOLD = 50;

function SliderHero({medias}: {medias: iMedia[]}) {
    const [index, setIndex] = useState(0);
    const [paused, setPaused] = useState(false);
    const [dragX, setDragX] = useState<number>();
    const intervalRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
    const touchRef = useRef<{x: number, y: number, horizontal?: boolean}>(undefined);
    const swipedRef = useRef(false);

    const startInterval = useCallback(() => {
        if (intervalRef.current)
            clearInterval(intervalRef.current);

        intervalRef.current = setInterval(() => {
            setIndex((prev) => (prev + 1) % medias.length);
        }, 6000);
    }, [medias.length]);

    const onSlide = (side: number) => {
        if (side > 0)
            setIndex((prev) => (prev + 1) % medias.length);
        else
            setIndex((prev) => (prev - 1 + medias.length) % medias.length);
        if (!paused)
            startInterval();
    };

    useEffect(() => {
        if (!medias.length || paused)
            return;
        startInterval();
        return () => clearInterval(intervalRef.current);
    }, [medias.length, startInterval, paused]);

    const onTouchStart = (e: React.TouchEvent) => {
        if (medias.length < 2)
            return;
        touchRef.current = {x: e.touches[0].clientX, y: e.touches[0].clientY};
        swipedRef.current = false;
        clearInterval(intervalRef.current);
    };

    const onTouchMove = (e: React.TouchEvent) => {
        const touch = touchRef.current;
        if (!touch)
            return;
        const dx = e.touches[0].clientX - touch.x;
        const dy = e.touches[0].clientY - touch.y;
        // the first clear movement decides: horizontal drags the slider, vertical lets the page scroll
        if (touch.horizontal === undefined && Math.max(Math.abs(dx), Math.abs(dy)) > 8)
            touch.horizontal = Math.abs(dx) > Math.abs(dy);
        if (touch.horizontal)
            setDragX(dx);
    };

    const onTouchEnd = () => {
        const touch = touchRef.current;
        touchRef.current = undefined;
        if (!touch)
            return;
        if (touch.horizontal && dragX !== undefined && Math.abs(dragX) > SWIPE_THRESHOLD) {
            swipedRef.current = true;
            onSlide(dragX < 0 ? 1 : -1);
        } else if (!paused)
            startInterval();
        setDragX(undefined);
    };

    return (<div className="overflow-x-clip w-full touch-pan-y"
                 onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}
                 onClickCapture={(e) => {
                     // a swipe must not open the movie under the finger
                     if (swipedRef.current) {
                         swipedRef.current = false;
                         e.preventDefault();
                         e.stopPropagation();
                     }
                 }}>
        <div className={`flex ${dragX === undefined ? "transition-transform duration-600 ease-out" : ""}`}
             style={{transform: `translateX(calc(-${100 * index}% + ${dragX ?? 0}px))`}}>
            {medias.length > 0 ?
                medias.map((media, i) => (<MediaHero key={i} media={media} eager={i === index || i === (index + 1) % medias.length} mediaKey={getMediaPath(media)} onHoverChange={setPaused} actionButton={
                                                                                       () => <Link href={formatURL(media)}>
                                                                                           <TitleMedia media={media} clickable={true} white={true}/>
                                                                                       </Link>}>
                    <Link href={formatURL(media)} className="size-full z-20 absolute"/>
                    {/* click zones to change slide with a mouse only: on touch screens they would cover the whole image, swipe is used instead */}
                    <div className="hidden pointer-fine:block h-full w-50 z-30 absolute left-0 custom-cursor-left" onClick={() => onSlide?.(-1)}/>
                    <div className="hidden pointer-fine:block h-full w-50 z-30 absolute right-0 custom-cursor-right" onClick={() => onSlide?.(1)}/>
                </MediaHero>)) :
                <MediaHero media={undefined} />
            }
        </div>
    </div>);
}

function filterAlreadyWatch(movies?: iMedia[]) {
    if (!movies)
        return [];
    return movies.filter(m => !m.complete && m.backdrop_url);
}
