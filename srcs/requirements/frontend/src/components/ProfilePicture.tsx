import {iUser} from "@/types/user";
import React from "react";
import LoadingImage from "@/components/ui/LoadingImage";
import {useTranslations} from "next-intl";
import {getApiFileUrl} from "@/services/apiClient";
import {useHoverEffect} from "@/components/ui/HoverEffect";

/** Centers the capitals in the circle: the font draws them under the middle of their line, and the letter spacing is also added after the last one.
 * The small ones are not moved: at 17px their capitals are 12px high, an even number like the circle, so the same space is left above and below.
 * At 16px they are 11px high, always half a pixel too high or too low on the screens that aren't Retina. */
const CENTERED = "-translate-y-[0.06em] -mr-[0.025em]";
const SMALL_CENTERED = "text-[1.0625rem] -mr-[0.025em]";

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

        if (size === 0 || size === 3)
            children = <h6 className={SMALL_CENTERED}>{initial}</h6>;
        else if (size === 1)
            children = <h4 className={`text-3xl sm:text-5xl ${CENTERED}`}>{initial}</h4>;
        else
            children = <h1 className={`text-6xl ${CENTERED}`}>{initial}</h1>;
    }

    return (<div {...hover.handlers} {...hover.moveProps} className={`group/hover ${hover.hoverClassName} ${hover.moveClassName} text-black relative overflow-hidden rounded-full bg-${color} hover:bg-${color}-hover ${sizes[size]} flex items-center justify-center border shrink-0 motion-reduce:hover:cursor-pointer ${className}`}>
        <div className="custom-noise opacity-30"/>
        {children}
        {hover.highlight}
    </div>);
}
