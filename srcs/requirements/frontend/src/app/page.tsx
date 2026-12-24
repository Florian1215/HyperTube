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

export default function HomePage() {
    const {user} = useAuth();
    const t = useTranslations("home");
    const tMeta = useTranslations("meta");
    const size = useResponsiveSize();
    const genreCount = {xs: 3, md: 4, lg: 6, xl: 8}[size];
    const heightAnimationLogo = {xs: 100, md: 200, lg: 250, xl: 300}[size];

    const {data: continueWatchingData} = useContinueWatching(user?.id);
    const {data: comingSoon} = useComingSoon(user?.id);
    const locale = useLocale();
    const {data: movies} = useItems("movies");
    const {data: series} = useItems("series");
    const shuffledPopular = useMemo(() => {
        const popular = [
            ...filterAlreadyWatch(movies?.results),
            ...filterAlreadyWatch(series?.results),
        ];
        return shuffleArray(popular);
    }, [movies?.results, series?.results]);

    const {data: featuredMovies} = useItems("movies", "featured");
    const {data: featuredSeries} = useItems("series", "featured");
    const sortedFeatured = useMemo(() => {
        const featured = [
            ...filterAlreadyWatch(featuredMovies?.results),
            ...filterAlreadyWatch(featuredSeries?.results),
        ] as iMediaDetails[];
        return featured.sort((a, b) => (b.feature_at ?? "").localeCompare(a.feature_at ?? ""));
    }, [featuredMovies?.results, featuredSeries?.results]);

    const {data: mostRatedMovies} = useItems("movies", "top-rated");
    const mostRated = filterAlreadyWatch(mostRatedMovies?.results);
    const shuffledMostRated = useMemo(() => shuffleArray(mostRated), [mostRated])

    const continueWatching = continueWatchingData?.results ?? [];

    const {data: directStreamMovies} = useItems("movies", SEARCH_DIRECTSTREAM);
    const {data: directStreamSeries} = useItems("series", SEARCH_DIRECTSTREAM);
    const directStream = useMemo(() => [
        ...filterAlreadyWatch(directStreamMovies?.results),
        ...filterAlreadyWatch(directStreamSeries?.results),
    ].sort((a, b) => (b.last_watched_at ?? "").localeCompare(a.last_watched_at ?? "")), [directStreamMovies?.results, directStreamSeries?.results]);

    const {data: friendAct} = useFollowingActivity(user?.id);
    const activities = (friendAct?.results ?? []).filter((activity) => activity.backdrop_url);

    return (<div>
        <PageMeta title={tMeta("home")} description={tMeta("homeDescription")}/>
        <AnimateLogo maxHeight={heightAnimationLogo} />
        <SliderHero medias={sortedFeatured.slice(0, 5)}/>
        <GenreTags genreCount={genreCount} className="justify-center w-full my-6 md:my-8"/>

        <div className={`flex flex-col ${GAP} ${PAGE_PX}`}>
            {activities.length > 0 && <Section title={t("friendsActivity")} href={`/search?type=${activities[0].type}&q=${encodeURIComponent(SEARCH_FRIENDS)}`}>
                <div className={`flex ${GAP} overflow-x-auto scrollbar-hide p-3 -m-3`}>
                    {groupActivities(activities).map((group) => <FriendActivityCard key={getActivityKey(group[0])} activities={group}/>)}
                </div>
            </Section>}
            {(continueWatching.length > 0) &&
            <Section title={t("continueWatching")} href={`/search?type=${continueWatching[0].type}&q=${encodeURIComponent(SEARCH_CONTINUE)}`}>
                <MediasGrid mediaSets={continueWatching} setLimit={true} showEpisode={true}/>
            </Section>}

            {
                (sortedFeatured === undefined || sortedFeatured.length > 5) &&
                <Section title={t("featured")} href="/search?type=movies&q=featured">
                    <MediasGrid mediaSets={sortedFeatured.slice(5, 10) ?? undefined} setLimit={true}/>
                </Section>
            }

            {
                (shuffledPopular === undefined || shuffledPopular.length > 0) &&
                <Section title={t("popular")} href={`/search?type=${shuffledPopular[0].type}&q=popular`}>
                    <MediasGrid mediaSets={shuffledPopular} setLimit={true}/>
                </Section>
            }

            <Section title={t("mostRated")} href="/search?type=movies&q=top-rated">
                <MediasGrid mediaSets={shuffledMostRated.length > 0 ? shuffledMostRated : undefined} setLimit={true}/>
            </Section>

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
    const [logoHeight, setLogoHeight] = useState(maxHeight);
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
                virtualScroll = Math.max(0, Math.min(virtualScroll, maxHeight));
                setLogoHeight(maxHeight - virtualScroll);
            }
        };
        window.addEventListener("wheel", handleWheel, {passive: false});
        return () => {window.removeEventListener("wheel", handleWheel);};
    }, [activeModal, searchOpen, maxHeight, minHeight]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setLogoHeight(maxHeight);
    }, [maxHeight]);

    useEffect(() => {
        function handleResize() {
            setLogoWidth(window.innerWidth);
        }
        handleResize();
        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
    }, []);

    if (logoWidth === 0)
        return null;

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
                medias.map((media, index) => (<MediaHero key={index} media={media} mediaKey={getMediaPath(media)} onHoverChange={setPaused} actionButton={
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
