"use client";

import React, {useEffect, useRef, useState} from "react";
import {useParams, useSearchParams} from "next/navigation";
import {tTorrentStream, torrentStreaming, torrentStreamStatus, updateDefaultTorrent, updateTorrentRequest, useMedia, useTorrentRequest, useTorrents} from "@/services/medias.service";
import LoadError, {isPageError} from "@/components/LoadError";
import MediaHero from "@/components/MediaHero";
import hasPerm from "@/utils/hasPerm";
import useNotification from "@/contexts/NotificationContext";
import {useLocale, useTranslations} from "next-intl";
import useAuth from "@/contexts/AuthContext";
import {API_URL, ApiError} from "@/services/apiClient";
import useModal from "@/contexts/ModalContext";
import MediaInfoSection from "@/app/[type]/[id]/MediaInfoSection";
import CommentsSection from "@/app/[type]/[id]/CommentsSection";
import Button from "@/components/ui/Button/Button";
import VideoPlayer from "@/components/ui/VideoPlayer";
import ResumeModal from "@/components/ResumeModal";
import ResumeWaiting, {ResumeMarker} from "@/components/ResumeWaiting";
import SmallText from "@/components/ui/SmallText";
import TextButton from "@/components/ui/Button/TextButton";
import {iWatchEpisode, tMedia, tResumeChoice} from "@/types/utils";
import EpisodeLabel from "@/components/EpisodeLabel";
import SerieSeasonsSection from "@/app/[type]/[id]/SerieSeasonsSection";
import MovieCollectionSection from "@/app/[type]/[id]/MovieCollectionSection";
import {useSeason} from "@/services/series.service";
import {iMovieDetails} from "@/types/movie";
import LetterboxdButton from "@/components/LetterboxdButton";
import useWatchlist from "@/hooks/useWatchlist";
import {BookmarkIcon, PlayPauseIcon, StarIcon, TorrentListIcon, TvIcon} from "@/components/Icons";
import {useQueryClient} from "@tanstack/react-query";
import retry, {isConnectionError} from "@/utils/retry";
import {getClickedImage, getEpisodeKey} from "@/utils/clickedMedia";
import PageMeta from "@/components/PageMeta";
import {castToTv, useTvStatus} from "@/services/tv.service";

// the same request is sent again after a network or server error, before giving up
const START_ATTEMPTS = 2;
// the download goes on during a cut: it's waited for longer once started
const STATUS_ATTEMPTS = 5;

/** The download failed: its detail, and its code when it's the same with every torrent. */
class StreamError extends Error {
    code: tTorrentStream["error_code"];

    constructor(res: tTorrentStream) {
        super(res.error ?? "");
        this.code = res.error_code;
    }
}

function useUrlEpisode(type: tMedia) {
    const searchParams = useSearchParams();
    const season = Number(searchParams.get("season"));
    const episode = Number(searchParams.get("episode"));

    if (type !== "series" || !Number.isInteger(season) || !Number.isInteger(episode) || season < 1 || episode < 1)
        return undefined;
    return {season, episode};
}

export default function MediaPage() {
    const params = useParams();
    const id = params.id as string;
    const type = params.type as tMedia;
    const {user} = useAuth();
    const {data: media, error, refetch} = useMedia(type, id);
    const [torrentId, setTorrentId] = useState<string | undefined>();
    const [startVideo, setStartVideo] = useState(false);
    const [streamPath, setStreamPath] = useState<string | undefined>();
    const {addNotification} = useNotification();
    const [errorStr, setError] = useState<undefined | string>();
    // the stream could not be started: shown above the buttons, a click opens the torrent selection
    const [startError, setStartError] = useState<{message: string, code?: tTorrentStream["error_code"] | "download_limit" | "connection" | "unavailable"} | undefined>();
    const tError = useTranslations("notifications.error");
    const tSuccess = useTranslations("notifications.success");
    const locale = useLocale();
    const {openModal} = useModal();
    const t = useTranslations("media");
    const tModal = useTranslations("modal.selectTorrent");
    const tMeta = useTranslations("meta");
    const meta = <PageMeta title={media?.title ?? tMeta("media", {type})} description={media ? (media.summary || tMeta("mediaDescription", {title: media.title})) : undefined}/>;
    const toggleWatchlist = useWatchlist();
    const featureBtn= (media && hasPerm(user, "medias.can_recommend_medias")) ? () => openModal({type: "set-feature", media: media}) : undefined;
    const [selectedEpisode, setSelectedEpisode] = useState<iWatchEpisode>();
    // an episode picked in the list or opened from a link (friends activity) shows its own image in the hero
    const [episodeChosen, setEpisodeChosen] = useState(false);
    const nextEpisode = media && "next_episode" in media ? media.next_episode : undefined;
    const urlEpisode = useUrlEpisode(type);
    const isNextEpisode = !urlEpisode || (urlEpisode.season === nextEpisode?.season_number && urlEpisode.episode === nextEpisode?.episode_number);
    const watchedEpisode: iWatchEpisode = selectedEpisode ?? {
        runtime: isNextEpisode ? (nextEpisode?.progress ?? 0) : 0,
        episode: urlEpisode?.episode ?? nextEpisode?.episode_number ?? 1,
        season: urlEpisode?.season ?? nextEpisode?.season_number ?? 1,
    };
    // the torrents that failed to start for this movie / episode: the API selects another one
    const [failedTorrents, setFailedTorrents] = useState<Record<string, string[]>>({});
    const episodeKey = (s: number, e: number) => type === "series" ? `${s}-${e}` : "movie";
    const excludedIds = failedTorrents[episodeKey(watchedEpisode.season, watchedEpisode.episode)];
    const {data: torrents, isLoading: torrentsLoading, error: torrentsError, refetch: refetchTorrents} = useTorrents(media, watchedEpisode.season, watchedEpisode.episode, excludedIds);
    const {data: season, isLoading: seasonLoading} = useSeason(id, watchedEpisode.season, type === "series");
    const episodeDetails = season?.episodes.find((e) => e.episode_number === watchedEpisode.episode);
    const episodeBackdrop = type === "series" && (episodeChosen || !!urlEpisode) ? episodeDetails?.poster_url : undefined;
    // the image of the serie is not displayed while waiting for the one of the episode
    const heroMedia = urlEpisode && seasonLoading ? undefined : media && episodeBackdrop ? {...media, backdrop_url: episodeBackdrop} : media;
    const mediaKey = `${type}/${id}`;
    const [cardImage, setCardImage] = useState(() => getClickedImage(mediaKey));
    const launching = !!torrentId && !errorStr;

    // the episode asked in the URL becomes the selected one, then the URL is cleaned
    useEffect(() => {
        if (!urlEpisode || !media)
            return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSelectedEpisode(watchedEpisode);
        setEpisodeChosen(true);
        const url = new URL(window.location.href);
        url.searchParams.delete("season");
        url.searchParams.delete("episode");
        window.history.replaceState(window.history.state, "", url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [urlEpisode?.season, urlEpisode?.episode, media]);
    const queryClient = useQueryClient();
    const bestTorrent = torrents?.results.find((torrent) => torrent.is_selected);
    const unavailable = !!media && !torrentsLoading && !bestTorrent;
    // C411 is down or refuses our requests (too many of them): nothing says that the torrent doesn't exist
    const c411Down = unavailable && torrentsError instanceof ApiError && torrentsError.status >= 500 && !!torrentsError.data?.detail?.startsWith("C411");
    // the search failed: same thing
    const torrentsDown = unavailable && !!torrentsError && !(torrentsError instanceof ApiError && torrentsError.status === 404);
    const {data: torrentRequest} = useTorrentRequest(media, watchedEpisode.season, !!user && unavailable && !torrentsDown);
    const {data: tvStatus} = useTvStatus(!!user);

    const getFollowingEpisode = (): iWatchEpisode | undefined => {
        if (media?.type !== "series" || !season)
            return undefined;
        const next = season.episodes.filter((e) => e.episode_number > watchedEpisode.episode).sort((a, b) => a.episode_number - b.episode_number)[0];
        if (next) {
            if (next.release_date && next.release_date > new Date().toISOString().slice(0, 10))
                return undefined;
            return {runtime: next.complete ? 0 : next.progress, episode: next.episode_number, season: watchedEpisode.season};
        }
        if ("number_of_seasons" in media && watchedEpisode.season < media.number_of_seasons)
            return {runtime: 0, episode: 1, season: watchedEpisode.season + 1};
        return undefined;
    }
    const followingEpisode = getFollowingEpisode();

    const [preloadFollowing, setPreloadFollowing] = useState(false);
    const preloadedTorrent = useRef<string | undefined>(undefined);
    const followingSeasonNumber = followingEpisode?.season ?? watchedEpisode.season;
    const {data: followingTorrents} = useTorrents(preloadFollowing ? media : undefined, followingSeasonNumber, followingEpisode?.episode);
    const followingTorrent = followingTorrents?.results.find((torrent) => torrent.is_selected);

    useEffect(() => {
        if (!preloadFollowing || !followingEpisode || !followingTorrent)
            return;
        const key = `${followingTorrent.id}-${followingEpisode.season}-${followingEpisode.episode}`;

        if (preloadedTorrent.current === key)
            return;
        preloadedTorrent.current = key;
        torrentStreaming(followingTorrent.id, followingEpisode.episode, followingEpisode.season).catch(() => {});
    }, [preloadFollowing, followingEpisode, followingTorrent]);

    const runtime = media?.type === "series" ? episodeDetails?.runtime : (media as iMovieDetails | undefined)?.runtime;
    const resumeAt = media?.type === "series" ? watchedEpisode.runtime : (media && !media.complete ? media.progress : 0);
    // the position to resume isn't downloaded: asked once by launch
    const [askingResume, setAskingResume] = useState(false);
    const [resumeChoice, setResumeChoice] = useState<tResumeChoice>();

    const resetResume = () => {
        setAskingResume(false);
        setResumeChoice(undefined);
    };

    const chooseResume = (choice: tResumeChoice) => {
        setAskingResume(false);
        setResumeChoice(choice);
    };

    const [autoPlay, setAutoPlay] = useState(false);

    useEffect(() => {
        if (!autoPlay || torrentsLoading)
            return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setAutoPlay(false);
        if (bestTorrent)
            setTorrentId(bestTorrent.id);
    }, [autoPlay, torrentsLoading, bestTorrent]);

    useEffect(() => {
        let cancelled = false;
        const startDownloading = async () => {
            if (torrentId) {
                try {
                    const episode = media?.type === "series" ? watchedEpisode.episode : undefined;
                    const seasonNumber = media?.type === "series" ? watchedEpisode.season : undefined;
                    const isCancelled = () => cancelled;
                    let res = await retry(() => torrentStreaming(torrentId, episode, seasonNumber), START_ATTEMPTS, isCancelled);
                    // nothing can be played yet, so not the position either. Otherwise, the player knows if it's there
                    if (!cancelled && !res.ready && res.status !== "error" && resumeAt > 0)
                        setAskingResume(true);
                    while (!cancelled && !res.ready) {
                        // not-downloaded: it was deleted meanwhile
                        if (res.status === "error" || res.status === "not-downloaded")
                            throw new StreamError(res);
                        await new Promise((resolve) => setTimeout(resolve, 2000));
                        res = await retry(() => torrentStreamStatus(torrentId, episode, seasonNumber), STATUS_ATTEMPTS, isCancelled);
                    }
                    if (cancelled)
                        return;
                    setStreamPath(res.stream);
                    setStartVideo(true);
                } catch (error) {
                    if (cancelled)
                        return;
                    resetResume();
                    // the server can't be reached: the torrent isn't the cause, the same one can be tried again
                    if (isConnectionError(error)) {
                        setStartError({message: tError("network"), code: "connection"});
                        setTorrentId(undefined);
                        return;
                    }
                    // the detail of the error (API, download or transcode server), an empty one shows "unknown error"
                    setStartError({message: error instanceof Error ? error.message : "", code: error instanceof StreamError ? error.code : error instanceof ApiError && error.status === 429 ? "download_limit" : null});
                    // the API can't start any download for now: not the torrent's fault either
                    if (error instanceof ApiError && error.status === 503) {
                        setStartError({message: error.message, code: "unavailable"});
                        setTorrentId(undefined);
                        return;
                    }
                    // the transcode server is down, or too many downloads without an account: not the torrent's fault, it can be retried later
                    if (error instanceof StreamError && error.code === "transcode_unreachable" || error instanceof ApiError && error.status === 429) {
                        setTorrentId(undefined);
                        return;
                    }
                    const key = episodeKey(watchedEpisode.season, watchedEpisode.episode);
                    setFailedTorrents((failed) => ({...failed, [key]: [...(failed[key] ?? []).filter((id) => id !== torrentId), torrentId]}));
                    setTorrentId(undefined);
                    // the list without this torrent is loaded right away: the other ones when they are displayed again
                    void queryClient.invalidateQueries({queryKey: ["torrents", media?.type ?? "", media?.id ?? ""], refetchType: "none"});
                }
            }
        }

        startDownloading().then(() => {});
        return () => {cancelled = true;};
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [torrentId]);

    if (isPageError(error, media))
        return (<>{meta}<LoadError error={error} translation={type === "series" ? "Serie" : "Film"} retryAction={() => void refetch()}/></>);

    const closePlayer = () => {
        setStartVideo(false);
        setTorrentId(undefined);
        setStreamPath(undefined);
        setError(undefined);
        setStartError(undefined);
        setPreloadFollowing(false);
        resetResume();
    }

    const startTorrent = (selectTorrentId: string) => {
        if (media?.type === "series")
            setSelectedEpisode(watchedEpisode);
        setStartError(undefined);
        setTorrentId(selectTorrentId);
    }

    const selectEpisode = (episode: iWatchEpisode) => {
        closePlayer();
        setCardImage(getClickedImage(getEpisodeKey(id, episode.season, episode.episode)));
        setSelectedEpisode(episode);
        setEpisodeChosen(true);
    }

    const showFollowingEpisode = () => {
        if (followingEpisode) {
            selectEpisode(followingEpisode);
            setAutoPlay(true);
        } else
            closePlayer();
    }

    const handleTorrent = async () => {
        if (torrents && bestTorrent)
            startTorrent(bestTorrent.id);
        else
            addNotification(tError("torrentNotFound"), "error");
    }

    const setDefaultTorrent = async (defaultTorrentId: string | null) => {
        if (!media)
            return undefined;
        const isSerie = media.type === "series";
        try {
            const res = await updateDefaultTorrent(media, defaultTorrentId, isSerie ? watchedEpisode.season : undefined, isSerie ? watchedEpisode.episode : undefined);
            void queryClient.invalidateQueries({queryKey: ["torrents", media.type, media.id]});
            return res.selected_id;
        } catch (error) {
            addNotification(error instanceof ApiError ? error.message : tError("unknown"), "error");
            return undefined;
        }
    }

    const handleRightClick = (e?: React.MouseEvent) => {
        e?.preventDefault();
        if (!torrents)
            return;
        openModal({type: "select-torrent", torrents: torrents.results, setTorrentId: startTorrent,
            setDefaultTorrent: hasPerm(user, "torrents.can_set_default_torrent") ? setDefaultTorrent : undefined});
    };

    const toggleTorrentRequest = async () => {
        if (!media || !torrentRequest)
            return;
        const isSerie = media.type === "series";
        try {
            const res = await updateTorrentRequest(media, !torrentRequest.requested, watchedEpisode.season);
            queryClient.setQueriesData({queryKey: ["torrent-request", media.type, media.id, isSerie ? watchedEpisode.season : undefined]}, res);
            void queryClient.invalidateQueries({queryKey: ["admin-requests"]});
        } catch (error) {
            addNotification(error instanceof ApiError ? error.message : tError("unknown"), "error");
        }
    }

    const castMedia = async () => {
        if (!media)
            return;
        const isSerie = media.type === "series";
        try {
            await castToTv(locale, media.type, media.id, isSerie ? watchedEpisode.season : undefined, isSerie ? watchedEpisode.episode : undefined);
            addNotification(tSuccess("castSent"), "success");
        } catch (error) {
            addNotification(error instanceof ApiError ? error.message : tError("unknown"), "error");
            void queryClient.invalidateQueries({queryKey: ["tv-status"]});
        }
    }

    const onClick = !torrentsLoading && bestTorrent ? handleTorrent : undefined;

    return (<div className="flex flex-col gap-6 xl:gap-10">
        {meta}
        {media && askingResume && <ResumeModal time={resumeAt} type={media.type} chooseAction={chooseResume} closeAction={closePlayer}/>}
        <MediaHero media={heroMedia} placeholderSrc={cardImage} childrenAction={() => {
            if (errorStr || !media)
                return undefined;
            if (startVideo && streamPath && runtime !== undefined) {
                const isSerie = media.type === "series";
                return <VideoPlayer key={streamPath} media={media} user={user} src={`${API_URL}${streamPath}`} streamId={streamPath.replace(/^stream\/|\/stream\.m3u8$/g, "")} runtime={runtime ?? 0}
                                    startAt={resumeAt} resumeChoice={resumeChoice} askingResume={askingResume} askResumeAction={() => setAskingResume(true)} resumeChoiceAction={setResumeChoice}
                                    seasonNumber={isSerie ? watchedEpisode.season : undefined} episodeNumber={isSerie ? watchedEpisode.episode : undefined} episodeName={isSerie ? episodeDetails?.name : undefined}
                                    setErrorAction={setError} tAction={t} nextEpisodeAction={followingEpisode ? showFollowingEpisode : undefined} nextEpisodeShownAction={() => setPreloadFollowing(true)} endedAction={isSerie ? showFollowingEpisode : undefined}/>;
            }
            return <div className={`size-full z-10 absolute ${onClick ? "custom-cursor-play" : ""}`} onClick={onClick}/>;}
        } actionButton={() => {
            const className = "font-bold md:h-12";
            const classNameFlex = `${className} flex items-center gap-1 sm:gap-3.5`;
            const iconButtonClass = `${className} px-2! sm:px-3! flex items-center justify-center`;
            const transcodeDown = startError?.code === "transcode_unreachable";
            const downloadLimit = startError?.code === "download_limit";
            // another torrent would fail the same way
            const noRetry = transcodeDown || downloadLimit;
            const errorButtonClass = "h-auto! py-1.5 sm:py-2 text-white! bg-red! enabled:hover:bg-red-hover!";

            if (startVideo || torrentId)
                return undefined;
            const gapClass = "gap-3 sm:gap-4 xl:gap-5";
            // the same gap separates the title, the error banner, the buttons (from each other too) and the message: the texts are
            // trimmed to their capitals, or their line box would add to it
            return (<div className={`relative flex flex-col z-30 items-center pb-1 sm:pb-2 xl:pb-4 ${gapClass}`}>
                {media?.type === "series" && <EpisodeLabel season={watchedEpisode.season} episode={watchedEpisode.episode} className="custom-caps-trim"/>}
                {/* the banner always takes the width of the Watch, Feature and Watchlist buttons, even when some are hidden:
                    an invisible copy of them gives the width, w-0 min-w-full keeps a long message from widening it */}
                <div className={`flex flex-col items-stretch ${gapClass}`}>
                {startError !== undefined && <div>
                    <div className="flex w-0 min-w-full">
                        {/* the next torrent of the automatic selection: the failed ones are skipped */}
                        {/* the transcode server is down, or the limit is reached: every torrent would fail the same way, nothing to click */}
                        <Button variant="secondary" darkMode={false} onClick={noRetry ? undefined : (onClick ?? (() => handleRightClick()))}
                                className={`flex-1 min-w-0 ${errorButtonClass} whitespace-normal! normal-case! font-medium flex flex-col items-center text-center text-xs! sm:text-sm! xl:text-base!`}>
                            {noRetry ? <span>{t(downloadLimit ? "downloadLimit" : "transcodeUnreachable")}</span> : <>
                                <span>{t("startError", {error: startError.message || t("startErrorUnknown")})}</span>
                                <span>{t(startError.code === "connection" ? "retryLaunch" : startError.code === "unavailable" ? "retryTorrents" : "retryOtherTorrent")}</span>
                            </>}
                        </Button>
                    </div>
                    <div aria-hidden={true} className={`invisible h-0 overflow-hidden flex ${gapClass}`}>
                        <Button className={classNameFlex}><PlayPauseIcon size={16} className="size-3 sm:size-4"/><span className="custom-caps-trim">{t(resumeAt > 0 ? "resume" : "watch")}</span></Button>
                        {!noRetry && <Button className={iconButtonClass}><TorrentListIcon size={20} className="size-4 sm:size-5"/></Button>}
                        <Button className={`${className} px-2! sm:px-4!`}><span className="hidden md:block custom-caps-trim">{t("setFeature")}</span><span className="block md:hidden"><StarIcon size={19}/></span></Button>
                        <Button className={`${classNameFlex} px-2! sm:px-4!`}><BookmarkIcon size={20}/><span className="hidden lg:block custom-caps-trim">{t("watchlist")}</span></Button>
                    </div>
                </div>}
                {/* the labels appear one after the other as the screen grows, so the whole row always fits in the image */}
                <div className={`flex flex-wrap justify-center ${gapClass}`}>
                    <Button variant="secondary" darkMode={false} className={classNameFlex} onClick={onClick} onContextMenu={handleRightClick}><PlayPauseIcon size={16} className="size-3 sm:size-4" color={onClick ? "black" : "gray"}/><span className="custom-caps-trim">{t(resumeAt > 0 ? "resume" : "watch")}</span></Button>
                    {startError !== undefined && !noRetry && <Button variant="secondary" darkMode={false} className={iconButtonClass} onClick={() => handleRightClick()}>
                        <span title={tModal("title")}><TorrentListIcon size={20} className="size-4 sm:size-5"/></span>
                    </Button>}
                    {/* the center of a star is below the middle of its box: raised by 1px to look centered */}
                    {featureBtn && <Button variant="secondary" darkMode={false} className={`${className} px-2! sm:px-4!`} onClick={featureBtn}><span className="hidden md:block custom-caps-trim">{t("setFeature")}</span><span className="block md:hidden -translate-y-px"><StarIcon size={19} color="black"/></span></Button>}
                    {user && media && <Button variant="outline" darkMode={false} className={`${classNameFlex} px-2! sm:px-4!`} onClick={() => void toggleWatchlist(media)}><BookmarkIcon size={20} color="white" filled={media.in_watchlist}/><span className="hidden lg:block custom-caps-trim">{t("watchlist")}</span></Button>}
                    {user && media && tvStatus?.online && <Button variant="outline" darkMode={false} className={`${classNameFlex} px-2! sm:px-4!`} onClick={() => void castMedia()}><TvIcon size={20} color="white"/><span className="hidden lg:block custom-caps-trim">{t("castToTv")}</span></Button>}
                    {media?.to_log_on_letterboxd && <LetterboxdButton movieId={media.id} label={t("logOnLetterboxd")} darkMode={false} className={classNameFlex}/>}
                </div>
                </div>
                {torrentsDown && <SmallText italic={false} className="custom-caps-trim text-white">
                    {t(c411Down ? "c411Down" : "torrentsDown")}
                    <TextButton className="ml-2 text-white italic hover:text-accent" onClick={() => void refetchTorrents()}>{t("retryTorrents")}</TextButton>
                </SmallText>}
                {unavailable && !torrentsDown && <SmallText italic={false} className="custom-caps-trim text-white">
                    {t(torrentRequest?.requested ? "torrentRequested" : "torrentUnavailable", {type})}
                    {torrentRequest && <TextButton className="ml-2 text-white italic hover:text-accent" onClick={() => void toggleTorrentRequest()}>{t(torrentRequest.requested ? "cancelTorrentRequest" : "requestTorrent", {type})}</TextButton>}
                </SmallText>}
            </div>);}
        }>
            {errorStr && <div className="z-30 size-full absolute inset-0 bg-black/80 flex items-center justify-center overflow-hidden">
                <div
                    className="max-w-4/5 sm:max-w-130 bg-white text-black border rounded-media p-3 sm:p-8 shadow-2xl text-center space-y-2 sm:space-y-4">
                    <p className="text-sm sm:text-xl font-medium text-red">{t("torrentError", {type})}</p>
                    <SmallText className="mb-4 sm:mb-6">{errorStr}</SmallText>
                    <Button darkMode={false} onClick={() => setError(undefined)}>{t("reloadPlayer")}</Button>
                </div>
            </div>}

            {/* the lights go down while the media gets ready */}
            {launching && <div className="absolute inset-0 animate-fade-in [animation-duration:2.5s]">
                <div className="absolute inset-0 bg-radial from-transparent to-black"/>
                <div className="custom-loading-dark opacity-40"/>
            </div>}

            {/* the same as in the player, that replaces it once the beginning of the video is ready */}
            {media && torrentId && !startVideo && resumeChoice === "wait" && <>
                <ResumeWaiting time={resumeAt} type={media.type} startAction={() => setResumeChoice("start")}/>
                <div className="absolute inset-x-0 bottom-0 z-20 h-4 bg-black-light"><ResumeMarker time={resumeAt} duration={(runtime ?? 0) * 60}/></div>
            </>}

            {torrentId && !startVideo && resumeChoice !== "wait" && <div className="absolute mx-auto w-full text-center bottom-1/20 max-w-70 animate-fade-in [animation-duration:1s]">
                <SmallText className="my-2 xl:my-4 text-white">{t("mediaDownloading", {type})}</SmallText>
            </div>}
        </MediaHero>
        <MediaInfoSection media={media} watchedBy={(media?.type === "series" ? episodeDetails?.watched_by : media?.watched_by) ?? []}/>
        {media && media.type === "series" && "next_episode" in media && <SerieSeasonsSection serie={media} watchedEpisode={watchedEpisode} setWatchedEpisode={selectEpisode}/>}
        {media && media.type === "movies" && <MovieCollectionSection key={media.id} media={media}/>}
        {media ? <CommentsSection media={media}/> : <div/>}
    </div>);
}
