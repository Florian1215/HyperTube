import React, {useEffect, useRef, useState} from "react";
import Hls from "hls.js";
import {useTranslations} from "next-intl";
import {FullScreenIcon, PlayPauseIcon, SubDelayIcon} from "@/components/Icons";
import IconButton from "@/components/ui/Button/IconButton";
import {iSub} from "@/utils/loadVTT";
import formatTime from "@/utils/formatTime";

// the playlist of some videos is only written once they are entirely downloaded
const RETRY_DELAY = 5000;
const SUBTITLE_STEP = 0.5;

/** A small player to synchronize the subtitles with its two arrows: nothing is saved in the history of the admin. */
export default function SubtitlePreview({src, subs, offset, moveSubtitleAction}: {src: string, subs: iSub[], offset: number, moveSubtitleAction?: (delay: number) => void}) {
    const t = useTranslations("adminPanel");
    const containerRef = useRef<HTMLDivElement>(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [time, setTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const videoRef = useRef<HTMLVideoElement>(null);
    const [text, setText] = useState("");

    useEffect(() => {
        const video = videoRef.current;
        if (!video)
            return;
        if (!Hls.isSupported()) {
            video.src = src;
            return () => {
                video.removeAttribute("src");
                video.load();
            };
        }
        const hls = new Hls({startPosition: 0});
        let retry: ReturnType<typeof setTimeout> | undefined;
        hls.on(Hls.Events.ERROR, (_, data) => {
            if (!data.fatal)
                return;
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                hls.recoverMediaError();
                return;
            }
            clearTimeout(retry);
            // a playlist never loaded has to be asked again, else the loading goes on where it stopped
            retry = setTimeout(() => hls.levels.length ? hls.startLoad() : hls.loadSource(src), RETRY_DELAY);
        });
        hls.loadSource(src);
        hls.attachMedia(video);
        return () => {
            clearTimeout(retry);
            hls.destroy();
        };
    }, [src]);

    // at each image: the timeupdate events, 4 times per second, are too late to judge the synchronization
    useEffect(() => {
        let frame: number;
        const update = () => {
            const subTime = (videoRef.current?.currentTime ?? 0) - offset;
            setText(subs.filter(({start, end}) => subTime >= start && subTime <= end).map((sub) => sub.text).join("\n"));
            frame = requestAnimationFrame(update);
        };
        frame = requestAnimationFrame(update);
        return () => cancelAnimationFrame(frame);
    }, [subs, offset]);

    useEffect(() => {
        const update = () => setIsFullscreen(document.fullscreenElement === containerRef.current);
        document.addEventListener("fullscreenchange", update);
        return () => document.removeEventListener("fullscreenchange", update);
    }, []);

    const togglePlay = () => {
        const video = videoRef.current;
        if (video?.paused)
            video.play().catch(() => {});
        else
            video?.pause();
    };

    // the whole player and not the video alone, that would have no subtitles
    const toggleFullscreen = () => {
        if (document.fullscreenElement)
            void document.exitFullscreen();
        else
            void containerRef.current?.requestFullscreen?.();
    };

    const updateDuration = () => {
        const video = videoRef.current;
        if (!video)
            return;
        // infinite when Safari reads itself a video still being converted
        setDuration(Number.isFinite(video.duration) ? video.duration : (video.seekable.length ? video.seekable.end(video.seekable.length - 1) : 0));
    };

    const seek = (e: React.PointerEvent<HTMLDivElement>) => {
        const {left, width} = e.currentTarget.getBoundingClientRect();
        if (videoRef.current && duration)
            videoRef.current.currentTime = Math.min(Math.max(0, (e.clientX - left) / width), 1) * duration;
    };

    return (<div ref={containerRef} className="relative w-full aspect-video bg-[#000000] overflow-hidden rounded-media text-white">
        <video ref={videoRef} className="size-full" playsInline={true} onClick={togglePlay} onPlay={() => setIsPlaying(true)} onPause={() => setIsPlaying(false)}
               onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onDurationChange={updateDuration} onProgress={updateDuration}/>
        {text && <div className="absolute inset-x-0 bottom-14 px-2 flex justify-center text-center pointer-events-none text-sm sm:text-xl font-bold custom-text-shadow">
            <div className="whitespace-pre-wrap leading-tight" dangerouslySetInnerHTML={{__html: text}}/>
        </div>}
        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 pt-6 bg-linear-to-t from-black/80 to-transparent">
            <div className="flex items-center justify-between mx-3">
                <div className="flex items-center gap-3">
                    <IconButton accent={true} color="white" onClick={togglePlay}><PlayPauseIcon isPlaying={isPlaying} color="current"/></IconButton>
                    <p className="text-sm">{formatTime(time)} / {formatTime(duration)}</p>
                </div>
                <div className="flex items-center gap-4">
                    {moveSubtitleAction && <>
                        <IconButton accent={true} color="white" title={t("decreaseSubDelay")} onClick={() => moveSubtitleAction(-SUBTITLE_STEP)}><SubDelayIcon direction="left" color="current"/></IconButton>
                        <IconButton accent={true} color="white" title={t("increaseSubDelay")} onClick={() => moveSubtitleAction(SUBTITLE_STEP)}><SubDelayIcon direction="right" color="current"/></IconButton>
                    </>}
                    <IconButton accent={true} color="white" onClick={toggleFullscreen}><FullScreenIcon iFullScreen={isFullscreen} color="current"/></IconButton>
                </div>
            </div>
            <div className="h-3 bg-gray cursor-pointer touch-none" onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                seek(e);
            }} onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                    seek(e);
            }}>
                <div className="h-full bg-accent" style={{width: `${duration ? (time / duration) * 100 : 0}%`}}/>
            </div>
        </div>
    </div>);
}
