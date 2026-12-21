import Hls from "hls.js";

// audioTracks and the native full screen are missing from the DOM types: only Safari has them
interface iNativeAudioTracks extends EventTarget {
    readonly length: number
    [index: number]: {enabled: boolean}
}

export interface iNativeVideo extends HTMLVideoElement {
    audioTracks?: iNativeAudioTracks
    webkitEnterFullscreen?: () => void
}

/** The iPhone plays the videos in its own player, whose menu only has the tracks of a stream that Safari reads itself:
 * with hls.js, it would have no subtitles and a single audio track. */
export function usesNativePlayer() {
    return /iPhone|iPod/.test(navigator.userAgent) || !Hls.isSupported();
}

/** The selected track. The previous one can still be enabled when another one is selected. */
export function getNativeAudio(video: iNativeVideo, previous: number) {
    const enabled = Array.from({length: video.audioTracks?.length ?? 0}, (_, index) => index).filter((index) => video.audioTracks?.[index].enabled);
    return enabled.find((index) => index !== previous) ?? enabled[0] ?? -1;
}

export function setNativeAudio(video: iNativeVideo, selected: number) {
    const tracks = video.audioTracks;
    if (!tracks?.[selected])
        return;
    tracks[selected].enabled = true;
    for (let index = 0; index < tracks.length; index++) {
        if (index !== selected)
            tracks[index].enabled = false;
    }
}

export function getNativeSubtitle(video: HTMLVideoElement) {
    const index = Array.from(video.textTracks).findIndex((track) => track.mode === "showing");
    return index === -1 ? undefined : index;
}

export function setNativeSubtitle(video: HTMLVideoElement, selected?: number) {
    Array.from(video.textTracks).forEach((track, index) => {
        track.mode = index === selected ? "showing" : "disabled";
    });
}
