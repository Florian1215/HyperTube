"use client";

import React, {useEffect, useEffectEvent, useRef, useState} from "react";
import {FullScreenIcon, PlayPauseIcon} from "@/components/Icons";
import CloseButton from "@/components/ui/Button/CloseButton";
import Hls from "hls.js";
import loadVTT, {iSub} from "@/utils/loadVTT";
import {getNativeAudio, getNativeSubtitle, iNativeVideo, setNativeAudio, setNativeSubtitle, usesNativePlayer} from "@/utils/nativePlayer";
import {useLocale} from "next-intl";
import useAuth from "@/contexts/AuthContext";
import {patchUser} from "@/services/users.service";
import {savePlayback, syncMediaProgress, updateVisitorProgress} from "@/services/medias.service";
import {openLetterboxd, useLetterboxd} from "@/services/letterboxd.service";
import {iMediaDetails} from "@/types/media";
import IconButton from "@/components/ui/Button/IconButton";
import {useQueryClient} from "@tanstack/react-query";
import {iUser} from "@/types/user";
import {tT} from "@/types/utils";
import formatTime from "@/utils/formatTime";
import WatchedMinutes from "@/utils/watchedMinutes";
import EpisodeLabel from "@/components/EpisodeLabel";
import ResumeWaiting, {ResumeMarker} from "@/components/ResumeWaiting";

interface iAudioTrack {
    id: number
    language: string
    title: string
}

interface iSubtitleTrack {
    language: string
    title: string
    forced: boolean
    file: string
}

interface iStreamTracks {
    audio: {language: string, title: string}[]
    subtitles: iSubtitleTrack[]
}

const SUBTITLE_LANG_KEY = "playerSubtitleLang";
const SUBTITLE_OFF = "off";
const SUBTITLE_RELOAD_DELAY = 15000;
// Safari chooses the tracks itself while the stream starts: the changes made during this time are not the ones of the user
const NATIVE_SETTLE_DELAY = 1500;
// the seconds of video ready after the position to resume before going there is offered
const RESUME_MARGIN = 5;
// how long the button to resume stays displayed at first and once it's ready, before it follows the other controls
const RESUME_ANNOUNCE_DELAY = 15000;

function getSaved(key: string) {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

function setSaved(key: string, value: string) {
    try {
        localStorage.setItem(key, value);
    } catch {}
}

function getSavedSubtitle(tracks: iSubtitleTrack[]) {
    const saved = getSaved(SUBTITLE_LANG_KEY);
    if (!saved || saved === SUBTITLE_OFF)
        return undefined;
    const sameLanguage = tracks.map((track, index) => ({track, index})).filter(({track}) => track.language === saved);
    return (sameLanguage.find(({track}) => !track.forced) ?? sameLanguage[0])?.index;
}

export default function VideoPlayer({media, src, streamId, runtime, startAt=0, resumeMissing=false, fromStart=false, fromStartAction, seasonNumber, episodeNumber, episodeName, user, setErrorAction, tAction, nextEpisodeAction, nextEpisodeShownAction, endedAction}: {media: iMediaDetails, src: string, streamId: string, runtime: number, startAt?: number, resumeMissing?: boolean, fromStart?: boolean, fromStartAction: () => void, seasonNumber?: number, episodeNumber?: number, episodeName?: string, user?: iUser, setErrorAction: (e: string) => void, tAction: tT, nextEpisodeAction?: () => void, nextEpisodeShownAction?: () => void, endedAction?: () => void}) {
    const videoRef = useRef<iNativeVideo>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const pauseCanvasRef = useRef<HTMLCanvasElement>(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isBuffering, setIsBuffering] = useState(false);
    const [currentTime, setCurrentTime] = useState(formatTime(0));
    const [downloadDuration, setDownloadDuration] = useState(0);
    const [fullDuration, setFullDuration] = useState(runtime * 60);
    const [durationString, setDurationString] = useState("");
    const [showControls, setShowControls] = useState(true);
    const resShowControl = useRef(showControls);
    const [fullscreenEnabled, setFullscreenEnabled] = useState(false);
    const [showSubtitleMenu, setShowSubtitleMenu] = useState(false);
    const [selectedSubtitle, setSelectedSubtitle] = useState<number | undefined>();
    const [subtitleTracks, setSubtitleTracks] = useState<iSubtitleTrack[]>([]);
    const [audioTracks, setAudioTracks] = useState<iAudioTrack[]>([]);
    const [selectedAudio, setSelectedAudio] = useState(-1);
    const [showAudioMenu, setShowAudioMenu] = useState(false);
    const hlsRef = useRef<Hls | null>(null);
    const [isNative] = useState(usesNativePlayer);
    const {updateUser} = useAuth();
    const locale = useLocale();
    const streamDir = src.slice(0, src.lastIndexOf("/") + 1);
    const timeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const [isSeeking, setIsSeeking] = useState(false);
    const [seekTime, setSeekTime] = useState(0);
    const progressBarRef = useRef<HTMLDivElement>(null);
    const seekTimeRef = useRef(0);
    const [subs, setSubs] = useState<iSub[]>([]);
    const [currentText, setCurrentText] = useState("");
    const [pictureRect, setPictureRect] = useState<{top: number, left: number, width: number, height: number}>();
    const playStateBeforeSeeking = useRef(false);
    const lastSent = useRef(0);
    const setComplete = useRef(false);
    const [watchedMinutes] = useState(() => new WatchedMinutes());
    const min15 = 15 * 60;
    const min5 = 5 * 60;
    const min3 = 3 * 60;
    const isLiveRef = useRef(true);
    const [streamEnded, setStreamEnded] = useState(false);
    const queryClient = useQueryClient();
    const resumed = useRef(false);
    // where the user stopped, while it's not transcoded yet: they wait for it, or the video starts from its beginning meanwhile
    const [resumeTarget, setResumeTarget] = useState<number>();
    const [resumeAnnounced, setResumeAnnounced] = useState(false);
    const pointerTypeRef = useRef("mouse");
    const tapRef = useRef<{time: number, timeout?: ReturnType<typeof setTimeout>}>({time: 0});
    const seekFeedbackTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const [seekFeedback, setSeekFeedback] = useState<{side: "left" | "right", amount: number}>();
    const barDuration = Math.max(fullDuration, downloadDuration);
    // already waited for before the player was there: the message stays until the stream is read
    const waitingResume = !fromStart && (resumeTarget !== undefined || (resumeMissing && downloadDuration === 0));
    const waitingResumeRef = useRef(false);
    const controlsVisible = showControls || showAudioMenu || showSubtitleMenu || waitingResume;
    const showNextEpisode = !!nextEpisodeAction && fullDuration > 0 && seekTime + min5 > fullDuration;

    const resumeReady = resumeTarget !== undefined && (streamEnded ? downloadDuration > resumeTarget : downloadDuration >= resumeTarget + RESUME_MARGIN);
    const showResume = resumeTarget !== undefined && !waitingResume && !showNextEpisode;

    useEffect(() => {
        if (!showResume)
            return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setResumeAnnounced(true);
        const timeout = setTimeout(() => setResumeAnnounced(false), RESUME_ANNOUNCE_DELAY);
        return () => clearTimeout(timeout);
    }, [showResume, resumeReady]);

    // the whole video is shorter than the position (another version of it): there is nowhere to go
    if (resumeTarget !== undefined && streamEnded && downloadDuration > 0 && !resumeReady)
        setResumeTarget(undefined);

    useEffect(() => {
        const video = videoRef.current;
        if (!video || waitingResume === waitingResumeRef.current)
            return;
        waitingResumeRef.current = waitingResume;
        if (waitingResume)
            video.pause();
        else
            video.play().catch(() => {});
    }, [waitingResume]);

    const goToResume = () => {
        const video = videoRef.current;
        if (!video || resumeTarget === undefined || !resumeReady)
            return;
        waitingResumeRef.current = false;
        video.currentTime = resumeTarget;
        setResumeTarget(undefined);
        video.play().then(() => {}).catch(() => {});
    };

    // chosen before the stream was there: it starts from the beginning, even if the position is available right away
    const isFromStart = useEffectEvent(() => fromStart);
    const onResumeReady = useEffectEvent(() => goToResume());

    useEffect(() => {
        if (waitingResume && resumeReady)
            onResumeReady();
    }, [waitingResume, resumeReady]);

    const {data: letterboxd} = useLetterboxd(media.type === "movies" ? user?.id : undefined);
    // the end credits of a movie
    const showLetterboxd = !!letterboxd?.username && media.type === "movies" && fullDuration > 0 && seekTime + min5 > fullDuration;

    useEffect(() => {
        if (showNextEpisode)
            nextEpisodeShownAction?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [showNextEpisode]);
    const completeBefore = episodeNumber === undefined ? min15 : min3;

    /* ------------------------------------------------ SAVED TRACKS ------------------------------------------------ */
    const saveSubtitle = (index?: number) => setSaved(SUBTITLE_LANG_KEY, index === undefined ? SUBTITLE_OFF : (subtitleTracks[index]?.language || SUBTITLE_OFF));

    const savePreferredAudio = (track: iAudioTrack) => {
        if (!user || media.original_language === "fr")
            return;
        const preferred = track.language === "fr" ? "vf" : (track.language === media.original_language ? "vo" : undefined);
        if (preferred && preferred !== (user.preferred_language ?? "vo"))
            patchUser(locale, ["preferred_language", preferred], user.id).then((data) => updateUser({preferred_language: data.preferred_language})).catch(() => {});
    };

    const getPreferredAudio = (tracks: iAudioTrack[]) => {
        const preferred = user ? (user.preferred_language === "vf" ? "fr" : media.original_language) : undefined;
        return tracks.find((track) => preferred && track.language === preferred);
    };

    /* ----------------------------------------------- NATIVE PLAYER ------------------------------------------------ */
    // The tracks chosen in the menu of the iOS player are saved like the ones of our menus
    const onNativeAudioChange = useEffectEvent((video: iNativeVideo, settled: boolean) => {
        const track = audioTracks[getNativeAudio(video, selectedAudio)];
        if (!track || track.id === selectedAudio)
            return;
        setSelectedAudio(track.id);
        if (settled)
            savePreferredAudio(track);
    });

    const onNativeSubtitleChange = useEffectEvent((video: iNativeVideo, settled: boolean) => {
        const subtitle = getNativeSubtitle(video);
        if (subtitle === selectedSubtitle)
            return;
        setSelectedSubtitle(subtitle);
        if (settled)
            saveSubtitle(subtitle);
    });

    // The stream read by Safari itself: native.m3u8 also has the subtitles, in the same order as tracks.json
    useEffect(() => {
        const video = videoRef.current;
        if (!video || !src || !isNative)
            return;
        const controller = new AbortController();
        const {signal} = controller;
        const streamTracks: Promise<iStreamTracks | undefined> = fetch(`${streamDir}tracks.json`, {signal})
            .then((res) => res.ok ? res.json() : undefined).catch(() => undefined);
        let settledAt = Infinity;

        const initTracks = async () => {
            const tracks = await streamTracks;
            if (signal.aborted || Date.now() > settledAt)
                return;
            const audio = (tracks?.audio ?? []).map(({language, title}, id) => ({id, language, title}));
            const wanted = getPreferredAudio(audio);
            if (wanted)
                setNativeAudio(video, wanted.id);
            setAudioTracks(audio);
            setSelectedAudio(wanted?.id ?? getNativeAudio(video, -1));

            const subtitles = tracks?.subtitles ?? [];
            // without a saved choice, the one of iOS is kept: it follows the accessibility settings of the device
            if (getSaved(SUBTITLE_LANG_KEY))
                setNativeSubtitle(video, getSavedSubtitle(subtitles));
            setSubtitleTracks(subtitles);
            setSelectedSubtitle(getNativeSubtitle(video));
            settledAt = Date.now() + NATIVE_SETTLE_DELAY;
        };

        const updateDuration = () => {
            const {seekable, duration} = video;
            if (!seekable.length)
                return;
            const available = Number.isFinite(duration) ? duration : seekable.end(seekable.length - 1);
            setDownloadDuration(available);
            if (!resumed.current) {
                resumed.current = true;
                if (startAt > 0 && startAt < available && !isFromStart())
                    video.currentTime = startAt;
                else if (startAt > 0)
                    setResumeTarget(startAt);
            }
            // the duration is infinite while the stream is being transcoded
            if (Number.isFinite(duration) && isLiveRef.current) {
                isLiveRef.current = false;
                setStreamEnded(true);
                setFullDuration(duration);
            }
        };

        // Safari adds the tracks one by one, after the metadata
        for (const target of [video.audioTracks, video.textTracks])
            target?.addEventListener("addtrack", initTracks, {signal});
        for (const event of ["loadedmetadata", "durationchange", "progress", "timeupdate"])
            video.addEventListener(event, updateDuration, {signal});
        video.audioTracks?.addEventListener("change", () => onNativeAudioChange(video, Date.now() > settledAt), {signal});
        video.textTracks.addEventListener("change", () => onNativeSubtitleChange(video, Date.now() > settledAt), {signal});
        video.addEventListener("error", () => setErrorAction(video.error?.message || "Playback error"), {signal});
        video.src = `${streamDir}native.m3u8`;
        return () => {
            controller.abort();
            video.removeAttribute("src");
            video.load();
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [src]);

    /* ---------------------------------------------------- INIT ---------------------------------------------------- */
    useEffect(() => {
        const video = videoRef.current;
        if (!video || !src || isNative)
            return;

        if (Hls.isSupported()) {
            const hls = new Hls({startPosition: 0});
            const controller = new AbortController();
            hlsRef.current = hls;
            hls.loadSource(src);
            hls.attachMedia(video);
            const streamTracks: Promise<iStreamTracks | undefined> = fetch(`${streamDir}tracks.json`, {signal: controller.signal})
                .then((res) => res.ok ? res.json() : undefined).catch(() => undefined);
            streamTracks.then((tracks) => {
                if (controller.signal.aborted || !tracks?.subtitles?.length)
                    return;
                setSubtitleTracks(tracks.subtitles);
                setSelectedSubtitle(getSavedSubtitle(tracks.subtitles));
            });
            hls.on(Hls.Events.MANIFEST_PARSED, async () => {
                const titles = (await streamTracks)?.audio ?? [];
                if (controller.signal.aborted)
                    return;
                const tracks = hls.audioTracks.map((track, index) => ({id: index, language: track.lang ?? "", title: titles[index]?.title ?? ""}));
                setAudioTracks(tracks);
                const wanted = getPreferredAudio(tracks);
                if (wanted && wanted.id !== hls.audioTrack)
                    hls.audioTrack = wanted.id;
                setSelectedAudio(wanted?.id ?? hls.audioTrack);
            });
            hls.on(Hls.Events.AUDIO_TRACK_SWITCHING, (_, data) => setSelectedAudio(data.id));
            hls.on(Hls.Events.LEVEL_LOADED, (_, data) => {
                if (data.details)
                    setDownloadDuration(data.details.totalduration);
                if (!resumed.current) {
                    resumed.current = true;
                    if (startAt > 0 && startAt < data.details.totalduration && !isFromStart())
                        video.currentTime = startAt;
                    else if (startAt > 0)
                        setResumeTarget(startAt);
                }
                if (!data.details.live && isLiveRef.current) {
                    isLiveRef.current = false;
                    setStreamEnded(true);
                    setFullDuration(data.details.totalduration);
                }
            });
            hls.on(Hls.Events.ERROR, async (_, data) => {
                if (data.fatal)
                    setErrorAction(data.error.message);
            });
            return () => {
                controller.abort();
                hlsRef.current = null;
                hls.destroy();
            };
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [src]);

    /* ------------------------------------------------- PLAY PAUSE ------------------------------------------------- */
    useEffect(() => {
        const video = videoRef.current;
        if (!video)
            return;
        // paused right away when the position to resume is missing
        video.play().catch(() => {});
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setDurationString(formatTime(fullDuration));
    }, [fullDuration]);

    useEffect(() => {
        const video = videoRef.current;

        if (!video)
            return;
        const drawPausedFrame = () => {
            const canvas = pauseCanvasRef.current;
            const context = canvas?.getContext("2d");

            if (!canvas || !context || !video.paused || !video.videoWidth)
                return;
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
        };
        const onPlay = () => {
            // hls.js also starts the video itself
            if (waitingResumeRef.current)
                video.pause();
            else
                setIsPlaying(true);
        };
        const onPause = () => {
            drawPausedFrame();
            setIsPlaying(false);
        };

        video.addEventListener("play", onPlay);
        video.addEventListener("pause", onPause);
        video.addEventListener("seeked", drawPausedFrame);
        return () => {
            video.removeEventListener("play", onPlay);
            video.removeEventListener("pause", onPause);
            video.removeEventListener("seeked", drawPausedFrame);
        };
    }, []);

    const togglePlay = () => {
        if (showSubtitleMenu)
            setShowSubtitleMenu(false);
        setShowAudioMenu(false);
        const video = videoRef.current;
        if (!video || waitingResumeRef.current)
            return;

        if (video.paused) {
            video.play().then(() => {
                resetHideTimer();
            });
        } else {
            video.pause();
            setShowControls(true);
        }
    };

    /* ------------------------------------------------- DOUBLE TAP ------------------------------------------------- */
    const seekBy = (side: "left" | "right") => {
        const video = videoRef.current;
        if (!video || waitingResumeRef.current)
            return;
        const delta = side === "left" ? -10 : 10;
        video.currentTime = Math.min(Math.max(0, video.currentTime + delta), video.duration || Infinity);

        setSeekFeedback((prev) => ({side, amount: prev?.side === side ? prev.amount + 10 : 10}));
        clearTimeout(seekFeedbackTimeoutRef.current);
        seekFeedbackTimeoutRef.current = setTimeout(() => setSeekFeedback(undefined), 700);
    };

    const handleVideoClick = (e: React.MouseEvent<HTMLVideoElement>) => {
        if (pointerTypeRef.current !== "touch")
            return togglePlay();

        const tap = tapRef.current;
        const now = e.timeStamp;
        const rect = e.currentTarget.getBoundingClientRect();
        const side = e.clientX - rect.left < rect.width / 2 ? "left" : "right";

        clearTimeout(tap.timeout);
        tap.timeout = undefined;
        if (now - tap.time < 300) {
            tap.time = now;
            seekBy(side);
            return;
        }
        tap.time = now;
        tap.timeout = setTimeout(() => {
            tap.timeout = undefined;
            togglePlay();
        }, 300);
    };

    /* --------------------------------------------------- PROGRESS ------------------------------------------------- */
    const handleTimeUpdate = () => {
        const video = videoRef.current;
        if (!video)
            return;
        setCurrentTime(formatTime(video.currentTime));
        if (!isSeeking)
            setSeekTime(video.currentTime);

        watchedMinutes.track(video.currentTime);
        // reached, with the button or by itself
        if (resumeTarget !== undefined && video.currentTime >= resumeTarget)
            setResumeTarget(undefined);

        if (setComplete.current || fullDuration <= 0)
            return;
        const progress = Math.floor(video.currentTime);
        if (!user && video.currentTime + completeBefore > fullDuration) {
            setComplete.current = true;
            updateVisitorProgress(streamId, 100).catch(() => {setComplete.current = false;});
        } else if (progress > min5 && Math.abs(progress - lastSent.current) >= 15) {
            const pourcent = Math.min(100, Math.ceil((video.currentTime / fullDuration) * 100));
            const {minutes} = watchedMinutes;
            // a few seconds after a move in the video are not a playback
            if (user && !minutes.length)
                return;
            lastSent.current = progress;
            if (!user) {
                updateVisitorProgress(streamId, pourcent).catch(() => {});
                return;
            }
            // the position to resume isn't lost while the video plays before it
            const saved = Math.max(progress, Math.floor(resumeTarget ?? 0));
            const savedPourcent = Math.max(pourcent, Math.min(100, Math.ceil((saved / fullDuration) * 100)));
            savePlayback(media.id, media.type, saved, savedPourcent, minutes, fullDuration, seasonNumber, episodeNumber).then((data) => {
                setComplete.current ||= !!data.finished;
                // already watched and only reopened: nothing changed
                if (!data.complete || data.finished)
                    syncMediaProgress(queryClient, user.id, media, data, episodeNumber);
            }).catch(() => {});
        }
    };

    const handleEnded = () => {
        // the controls stay visible with the button to log the movie
        setShowControls(true);
        endedAction?.();
    };

    const logOnLetterboxd = () => {
        videoRef.current?.pause();
        openLetterboxd(media.id);
    };

    const getTimeFromClientX = (clientX: number) => {
        const video = videoRef.current;
        if (!video || !progressBarRef.current)
            return 0;

        const rect = progressBarRef.current.getBoundingClientRect();
        const percent = (clientX - rect.left) / rect.width;
        return Math.max(0, percent * downloadDuration);
    };

    useEffect(() => {
        if (!isSeeking)
            return;

        const handleMove = (e: MouseEvent) => {
            const time = getTimeFromClientX(e.clientX);
            if (videoRef.current && time < videoRef.current.duration) {
                seekTimeRef.current = time;
                setSeekTime(time);
            }
        };

        const handleUp = () => {
            const video = videoRef.current;
            if (!video)
                return;
            if (seekTimeRef.current < video.duration)
                video.currentTime = seekTimeRef.current;
            setIsSeeking(false);
            if (playStateBeforeSeeking.current)
                video.play().then(() => {});
        };

        window.addEventListener("mousemove", handleMove);
        window.addEventListener("mouseup", handleUp);

        return () => {
            window.removeEventListener("mousemove", handleMove);
            window.removeEventListener("mouseup", handleUp);
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isSeeking, seekTime]);

    const handleSeekStart = (e: React.MouseEvent<HTMLDivElement>) => {
        const video = videoRef.current;
        if (!video || waitingResume)
            return;

        playStateBeforeSeeking.current = isPlaying;
        setIsSeeking(true);
        const time = getTimeFromClientX(e.clientX);
        setSeekTime(time);
        seekTimeRef.current = time;
        video.pause();
    };

    /* ----------------------------------------------- PICTURE AREA ------------------------------------------------- */
    useEffect(() => {
        const video = videoRef.current;
        const container = containerRef.current;
        if (!video || !container)
            return;

        const update = () => {
            const {clientWidth: width, clientHeight: height} = container;
            if (!video.videoWidth || !video.videoHeight) {
                setPictureRect(undefined);
                return;
            }
            const scale = Math.min(width / video.videoWidth, height / video.videoHeight);
            const pictureWidth = video.videoWidth * scale;
            const pictureHeight = video.videoHeight * scale;
            setPictureRect({top: (height - pictureHeight) / 2, left: (width - pictureWidth) / 2, width: pictureWidth, height: pictureHeight});
        };

        const observer = new ResizeObserver(update);
        observer.observe(container);
        video.addEventListener("loadedmetadata", update);
        video.addEventListener("resize", update);
        return () => {
            observer.disconnect();
            video.removeEventListener("loadedmetadata", update);
            video.removeEventListener("resize", update);
        };
    }, []);

    /* ------------------------------------------------ FULL SCREEN ------------------------------------------------- */
    const toggleFullscreen = async () => {
        if (showSubtitleMenu)
            setShowSubtitleMenu(false);
        setShowAudioMenu(false);
        const container = containerRef.current;
        if (!container)
            return ;
        // iOS has its own player in full screen: the iPad could also display ours, but the iPhone can't
        const video = videoRef.current;
        if (isNative && video?.webkitEnterFullscreen) {
            video.webkitEnterFullscreen();
            return;
        }
        setFullscreenEnabled(!fullscreenEnabled);
        if (!document.fullscreenElement)
            await container.requestFullscreen();
        else
            await document.exitFullscreen();
    }

    /* ------------------------------------------------- SUBTITLES -------------------------------------------------- */
    useEffect(() => {
        const t = videoRef.current?.currentTime ?? 0;
        setCurrentText(subs.filter(s => t >= s.start && t <= s.end).map(s => s.text).join("\n"));
    }, [seekTime, subs]);

    // the native player displays the subtitles itself
    const subtitleFile = isNative || selectedSubtitle === undefined ? undefined : subtitleTracks[selectedSubtitle]?.file;

    useEffect(() => {
        if (!subtitleFile) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setSubs([]);
            return;
        }
        const controller = new AbortController();
        const load = () => loadVTT(`${streamDir}${subtitleFile}`, controller.signal).then((newSubs) => {
            if (!controller.signal.aborted)
                setSubs(newSubs);
        }).catch(() => {});
        load();
        const interval = streamEnded ? setTimeout(load, SUBTITLE_RELOAD_DELAY) : setInterval(load, SUBTITLE_RELOAD_DELAY);
        return () => {
            controller.abort();
            clearInterval(interval);
        };
    }, [subtitleFile, streamDir, streamEnded]);

    const changeSubtitle = (index?: number) => {
        if (isNative && videoRef.current)
            setNativeSubtitle(videoRef.current, index);
        setSelectedSubtitle(index);
        saveSubtitle(index);
        setShowSubtitleMenu(false);
    };

    const changeAudio = (track: iAudioTrack) => {
        if (hlsRef.current)
            hlsRef.current.audioTrack = track.id;
        else if (isNative && videoRef.current)
            setNativeAudio(videoRef.current, track.id);
        else
            return;
        setSelectedAudio(track.id);
        setShowAudioMenu(false);
        savePreferredAudio(track);
    };

    const getTrackLabel = (track: {language: string, title: string, forced?: boolean}, index: number) => {
        let label = "";
        try {
            label = track.language ? (new Intl.DisplayNames([locale], {type: "language"}).of(track.language) ?? "") : "";
        } catch {}
        label = label ? label.charAt(0).toUpperCase() + label.slice(1) : `${tAction("track")} ${index + 1}`;
        const details = [track.title, track.forced ? tAction("forcedSubtitles") : ""].filter((detail) => detail && detail.toLowerCase() !== label.toLowerCase());
        return details.length ? `${label} (${details.join(", ")})` : label;
    };

    /* ------------------------------------------------ HIDE CONTROL ------------------------------------------------ */
    const resetHideTimer = () => {
        setShowControls(true);
        if (timeoutRef.current)
            clearTimeout(timeoutRef.current);

        timeoutRef.current = setTimeout(() => {
            if (resShowControl.current)
                setShowControls(false);
        }, 2500);
    };

    useEffect(() => {
        resShowControl.current = isPlaying;
    }, [isPlaying]);

    /* -------------------------------------------------- KEYBOARD -------------------------------------------------- */
    useEffect(() => {
        const handleKey = (e: KeyboardEvent) => {
            const active = document.activeElement;

            if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA"))
                return;
            const video = videoRef.current;
            if (!video)
                return;
            if (showSubtitleMenu)
                setShowSubtitleMenu(false);
            setShowAudioMenu(false);

            switch (e.code) {
                case "Space":
                    // the button to watch from the start
                    if (waitingResumeRef.current && active?.tagName === "BUTTON")
                        return;
                    e.preventDefault();
                    togglePlay();
                    break;

                case "ArrowRight":
                    e.preventDefault();
                    const newTime = video.currentTime + 10;
                    if (newTime < video.duration && !waitingResumeRef.current)
                        video.currentTime = newTime;
                    break;

                case "ArrowLeft":
                    e.preventDefault();
                    if (!waitingResumeRef.current)
                        video.currentTime = Math.max(0, video.currentTime - 10);
                    break;

                case "KeyF":
                    e.preventDefault();
                    toggleFullscreen().then(() => {});
                    break;

                case "KeyC":
                    e.preventDefault();
                    setShowSubtitleMenu((prev) => !prev);
                    break;
            }
        };

        window.addEventListener("keydown", handleKey);
        return () => window.removeEventListener("keydown", handleKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /* ---------------------------------------------- REACT COMPONENT ----------------------------------------------- */
    return (<div ref={containerRef} className={`${resumeMissing ? "" : "animate-fade-in [animation-duration:900ms]"} absolute inset-0 size-full overflow-hidden z-10 ${waitingResume ? "" : `${showControls ? "bg-black" : "bg-[#000000]"}${(isBuffering && seekTime === 0) ? "/10" : ""}`}`} onMouseMove={resetHideTimer} >
        {isBuffering && seekTime != 0 && !waitingResume && (<div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="size-14 animate-spin border-10 rounded-full border-white border-t-transparent" />
        </div>)}

        {/* the image of the media stays visible while waiting */}
        <video ref={videoRef} className={`size-full ${waitingResume ? "invisible" : ""} ${!isPlaying ? "custom-cursor-play" : (showControls ? "" : "cursor-none")}`}
            onPointerDown={(e) => pointerTypeRef.current = e.pointerType} onClick={handleVideoClick} onTimeUpdate={handleTimeUpdate} onEnded={handleEnded} controls={false}
            onWaiting={() => setIsBuffering(true)}
            onPlaying={() => setIsBuffering(false)}
            onCanPlay={() => setIsBuffering(false)}>
        </video>
        <canvas ref={pauseCanvasRef} className={`absolute inset-0 size-full object-contain pointer-events-none ${isPlaying || waitingResume ? "invisible" : ""}`}/>
        <div style={{opacity: !isPlaying && !waitingResume ? 0.5 : 0}} className="custom-noise transition-opacity duration-300"/>
        {seekFeedback && <div className={`absolute inset-y-0 w-1/2 flex items-center justify-center pointer-events-none bg-white/10 z-20 ${seekFeedback.side === "left" ? "left-0 rounded-r-[50%]" : "right-0 rounded-l-[50%]"}`}>
            <p className="text-white font-bold tracking-widest text-xs font-wide">{seekFeedback.side === "left" ? `-${seekFeedback.amount}s` : `+${seekFeedback.amount}s`}</p>
        </div>}

        {currentText && <div className={`absolute flex items-end pointer-events-none ${pictureRect ? "" : "inset-0"} ${isPlaying ? "z-10" : ""}`} style={pictureRect}>
            <div className="w-full flex justify-center px-2 pb-3 sm:pb-8 xl:pb-10 text-center text-base sm:text-xl md:text-2xl xl:text-3xl 2xl:text-4xl text-white font-bold custom-text-shadow">
                <div className="shrink-0 whitespace-pre leading-tight" dangerouslySetInnerHTML={{ __html: currentText }}/>
            </div>
        </div>}
        {waitingResume && <ResumeWaiting time={resumeTarget ?? startAt} type={media.type} startAction={fromStartAction}/>}
        {/* stays visible under the cursor: its message only appears after a while */}
        {showResume && <div className={`group/resume absolute top-2 right-3 sm:top-4 sm:right-6 z-30 flex flex-col items-end transition-opacity duration-300 hover:opacity-100 hover:pointer-events-auto ${controlsVisible || resumeAnnounced ? "opacity-100" : "opacity-0 pointer-events-none"}`}>
            <button onClick={goToResume} aria-disabled={!resumeReady} aria-describedby={resumeReady ? undefined : "resume-not-ready"} className={`px-3 sm:px-5 h-8 sm:h-10 uppercase font-bold whitespace-nowrap text-sm sm:text-base rounded-media border bg-white ${resumeReady ? "text-black hover:bg-white-light" : "text-gray cursor-default"}`}>{tAction("goToPosition", {time: formatTime(resumeTarget)})}</button>
            {!resumeReady && <p id="resume-not-ready" role="tooltip" className="absolute top-full mt-1.5 w-max max-w-48 sm:max-w-68 px-2 py-1 text-right text-xs sm:text-sm text-white bg-black/75 rounded-media pointer-events-none opacity-0 transition-opacity duration-200 group-hover/resume:opacity-100 group-hover/resume:delay-700 group-has-focus-visible/resume:opacity-100 pointer-coarse:group-focus-within/resume:opacity-100">{tAction("resumeChoice.notReady")}</p>}
        </div>}
        <div className={`absolute inset-0 flex items-end pointer-events-none transition-opacity duration-300 ${controlsVisible ? "opacity-100" : "opacity-0"}`}>
            {showNextEpisode &&
                <button onClick={nextEpisodeAction} className="pointer-events-auto absolute top-2 right-3 sm:top-4 sm:right-6 z-30 px-3 sm:px-5 h-8 sm:h-10 uppercase font-bold whitespace-nowrap text-sm sm:text-base rounded-media border bg-white text-black hover:bg-white-light">{tAction("nextEpisode")}</button>}
            {showLetterboxd &&
                <button onClick={logOnLetterboxd} className="pointer-events-auto absolute top-2 right-3 sm:top-4 sm:right-6 z-30 px-3 sm:px-5 h-8 sm:h-10 uppercase font-bold whitespace-nowrap text-sm sm:text-base rounded-media border bg-white text-black hover:bg-white-light">{tAction("logOnLetterboxd")}</button>}
            <div className="bg-gradient" />
            {seasonNumber !== undefined && episodeNumber !== undefined && <div className="absolute top-2 left-3 sm:top-4 sm:left-6 z-20 max-w-1/2 text-left text-white">
                {episodeName && <p className="font-semibold uppercase truncate sm:text-lg">{episodeName}</p>}
                <EpisodeLabel season={seasonNumber} episode={episodeNumber}/>
            </div>}
            <div className="flex flex-col w-full z-20 pointer-events-auto gap-4 text-white">
                <div className="mx-3 sm:mx-4 flex justify-between items-center">
                    <div className="flex gap-2 sm:gap-4 items-center">
                        <IconButton accent={true} color="white" className="px-1 sm:px-3" onClick={togglePlay}><PlayPauseIcon isPlaying={isPlaying} color="current"/></IconButton>
                        <p>{isSeeking ? formatTime(seekTime) : currentTime} / {durationString}</p>
                    </div>

                    <div className="flex gap-2 sm:gap-4 items-center">
                        {audioTracks.length > 1 && <button title={tAction("audio")} onClick={() => {
                            setShowSubtitleMenu(false);
                            setShowAudioMenu((prev) => !prev);
                        }} className="flex items-center h-6.5 px-2 font-wide border rounded-media hover:text-accent uppercase"><span className="custom-caps-trim">{audioTracks.find((track) => track.id === selectedAudio)?.language || tAction("audio")}</span></button>}
                        {showAudioMenu && <TracksMenu title={tAction("audio")} onClose={() => setShowAudioMenu(false)}>
                            {audioTracks.map((track, index) => <TrackButton key={track.id} selected={track.id === selectedAudio} onClick={() => changeAudio(track)}>{getTrackLabel(track, index)}</TrackButton>)}
                        </TracksMenu>}
                        {subtitleTracks.length > 0 && <button title={tAction("subtitles")} onClick={() => {
                            setShowAudioMenu(false);
                            setShowSubtitleMenu((prev) => !prev);
                        }} className={`flex items-center h-6.5 px-2 font-wide border rounded-media ${selectedSubtitle !== undefined ? "text-black bg-white hover:bg-accent" : "hover:text-accent"}`}><span className="custom-caps-trim">CC</span></button>}
                        {showSubtitleMenu && <TracksMenu title={tAction("subtitles")} onClose={() => setShowSubtitleMenu(false)}>
                            <TrackButton selected={selectedSubtitle === undefined} onClick={() => changeSubtitle()}>{tAction("subtitlesOff")}</TrackButton>
                            {subtitleTracks.map((track, index) => <TrackButton key={index} selected={index === selectedSubtitle} onClick={() => changeSubtitle(index)}>{getTrackLabel(track, index)}</TrackButton>)}
                        </TracksMenu>}

                        <IconButton accent={true} color="white" className="px-1 sm:px-3" onClick={toggleFullscreen}><FullScreenIcon iFullScreen={fullscreenEnabled} color="current"/></IconButton>
                    </div>
                </div>

                <div className="relative w-full h-4 bg-black-light border-t-black">
                    {(resumeTarget !== undefined || waitingResume) && <ResumeMarker time={resumeTarget ?? startAt} duration={barDuration}/>}
                    <div ref={progressBarRef} className="h-full bg-gray cursor-pointer select-none" onMouseDown={handleSeekStart} style={{width: `${barDuration ? (downloadDuration / barDuration) * 100 : 0}%`}}>
                        <div className="pointer-events-none h-full bg-accent" style={{width: `${downloadDuration ? (seekTime / downloadDuration) * 100 : 0}%`}} />
                    </div>
                </div>
            </div>
        </div>
    </div>);
}

function TracksMenu({title, onClose, children}: {title: string, onClose: () => void, children: React.ReactNode}) {
    return (<div className="absolute inset-0 z-50 flex flex-col justify-end bg-black/60 text-dblack sm:inset-auto sm:bottom-12 sm:right-8 sm:block sm:bg-transparent sm:py-6 sm:px-8" onClick={onClose}>
        {/* mobile: a bottom sheet following the light / dark theme */}
        <div className="flex flex-col max-h-[75%] bg-dwhite border-t border-dblack/30 sm:max-h-none sm:bg-transparent sm:border-0" onClick={(e) => e.stopPropagation()}>
            <div className="flex shrink-0 items-center justify-between px-4 py-2 border-b border-dblack/30 sm:hidden">
                <p className="font-wide uppercase">{title}</p>
                <CloseButton size={24} color="dblack" onClickAction={onClose}/>
            </div>
            <div className="flex min-h-0 flex-col overflow-y-auto overscroll-contain sm:gap-1 sm:items-start sm:bg-white sm:py-4 sm:px-5 sm:shadow-[8px_7px_0_var(--color-cblack)] sm:border sm:rounded-media sm:border-black sm:text-black sm:text-left sm:max-h-[60vh]">
                {children}
            </div>
        </div>
    </div>);
}

function TrackButton({selected, onClick, children}: {selected: boolean, onClick: () => void, children: React.ReactNode}) {
    return (<button className={`flex items-center gap-3 w-full px-4 py-3 border-b border-dblack/15 text-base text-left wrap-break-word sm:w-auto sm:p-0 sm:border-0 sm:text-lg sm:whitespace-nowrap ${selected ? "font-base font-light text-accent sm:text-black" : "font-hairline hover:text-accent"}`} onClick={onClick}>
        <span className={`size-2 shrink-0 rounded-full bg-accent sm:hidden ${selected ? "" : "invisible"}`}/>
        {children}
    </button>);
}
