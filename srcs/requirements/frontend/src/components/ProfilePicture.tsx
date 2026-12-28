import {iUser} from "@/types/user";
import React from "react";
import LoadingImage from "@/components/ui/LoadingImage";
import {useTranslations} from "next-intl";
import {getApiFileUrl} from "@/services/apiClient";
import {useHoverEffect} from "@/components/ui/HoverEffect";

/** At 17px and 20px, the capitals are 12px and 14px high: an even number like their circle, for the same space above and below on every screen. */
const INITIALS_SIZES = ["text-[1.25rem]", "text-3xl sm:text-5xl", "text-6xl", "text-[1.0625rem]"];

export default function ProfilePicture({user, size = 0, color, className}: {user: iUser, size?: 0 | 1 | 2 | 3, color?: string, className?: string}) {
    const sizes = ["size-10", "size-20 sm:size-26", "size-38 sm:size-45", "size-8"];
    const t = useTranslations("common");
    const hover = useHoverEffect({shift: 4, scale: 1.08});
    let children;

    if (user.profile_picture)
        children = <LoadingImage key={user.profile_picture} className="w-full h-full object-cover" height={200} width={200} unoptimized={true} src={getApiFileUrl(user.profile_picture)} alt={t("profilePictureAlt")} />;
    else {
        const initial = user.username.slice(0, 2);

        if (color === undefined)
            color = user.color;

        // in SVG, the line under the letters is placed from the center of the circle: half the height of the capitals lower.
        // In HTML, each browser places it in its own way: the initials were too high on Firefox
        children = <svg className={`custom-condensed size-full overflow-visible pointer-events-none ${INITIALS_SIZES[size]}`}>
            <text x="50%" y="50%" dy="0.345em" textAnchor="middle" fill="currentColor">{initial}</text>
        </svg>;
    }

    return (<div {...hover.handlers} {...hover.moveProps} className={`group/hover ${hover.hoverClassName} ${hover.moveClassName} text-black relative overflow-hidden rounded-full bg-${color} hover:bg-${color}-hover ${sizes[size]} flex items-center justify-center border shrink-0 motion-reduce:hover:cursor-pointer ${className}`}>
        <div className="custom-noise opacity-30"/>
        {children}
        {hover.highlight}
    </div>);
}
