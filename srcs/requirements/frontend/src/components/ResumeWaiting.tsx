import React from "react";
import {useTranslations} from "next-intl";
import {tMedia} from "@/types/utils";
import formatTime from "@/utils/formatTime";

/** Over the image of the media, until the position to resume is downloaded. */
export default function ResumeWaiting({time, type, startAction}: {time: number, type: tMedia, startAction: () => void}) {
    const t = useTranslations("media.resumeChoice");

    return (<div role="status" className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-1.5 sm:gap-4 px-4 pb-14 sm:pb-20 text-center text-white bg-black/60 cursor-default">
        <p className="font-bold sm:text-xl">{t("resumeAt", {time: formatTime(time)})}</p>
        <p className="max-w-120 text-xs sm:text-base">{t("waiting", {type})}</p>
        <button className="text-xs sm:text-sm hover:text-accent" onClick={startAction}>{t("start")}</button>
    </div>);
}

/** The position to resume on the progress bar, even where the video isn't downloaded yet. */
export function ResumeMarker({time, duration}: {time: number, duration: number}) {
    if (duration <= 0)
        return null;
    return (<div className="absolute inset-y-0 z-10 w-1.5 -translate-x-1/2 rounded-full bg-accent pointer-events-none" style={{left: `${Math.min(100, (time / duration) * 100)}%`}}/>);
}
