import React from "react";
import {useTranslations} from "next-intl";
import {CommentIcon, HeartIcon} from "@/components/Icons";
import {iWatchedBy} from "@/types/media";

const BADGE_CLASSNAME = "absolute -bottom-1 z-10 flex items-center justify-center size-4";

/** On the picture of a user: a heart when they liked the media, a bubble when they commented it. */
export default function OpinionBadges({user}: {user: Pick<iWatchedBy, "has_comment" | "has_like">}) {
    const tMedia = useTranslations("media");

    return (<>
        {user.has_like && <span title={tMedia("liked")} className={`${BADGE_CLASSNAME} -left-1`}>
            <HeartIcon size={12} color="red" filled={true}/>
        </span>}
        {user.has_comment && <span title={tMedia("commented")} className={`${BADGE_CLASSNAME} -right-1`}>
            <CommentIcon size={12} color="dblack"/>
        </span>}
    </>);
}
