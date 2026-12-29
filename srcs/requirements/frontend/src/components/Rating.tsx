import Stars from "@/components/Stars";
import React from "react";
import {useLocale} from "next-intl";
import {iMedia} from "@/types/media";

export default function Rating({media, size, starsClassName}: {media?: iMedia, size?: number, starsClassName?: string}) {
    const locale = useLocale();

    if (!media)
        return (<div className="h-5.5 w-full max-w-28">
            <div className="custom-loading rounded-media"/>
        </div>);

    const rating = media.rating / 2;
    return (<div className="flex items-center gap-1.5">
        <p className="w-7 shrink-0 whitespace-nowrap font-medium tracking-widest text-dblack">{rating.toLocaleString(locale, {minimumFractionDigits: 1, maximumFractionDigits: 1})}</p>
        <span className={starsClassName}><Stars rating={rating} size={size}/></span>
    </div>);
}
