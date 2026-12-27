import React from "react";
import {useTranslations} from "next-intl";
import useAuth from "@/contexts/AuthContext";
import useLike from "@/hooks/useLike";
import IconButton from "@/components/ui/Button/IconButton";
import {HeartIcon} from "@/components/Icons";
import {iMedia} from "@/types/media";

/** A heart, gray then red when the media is liked. Only once the media is watched, but one liked on Letterboxd without a view can still be unliked. */
export default function LikeButton({media}: {media: iMedia}) {
    const {user} = useAuth();
    const t = useTranslations("media");
    const toggleLike = useLike();

    if (!user || !(media.seen || media.liked))
        return null;
    return (<IconButton title={t(media.liked ? "unlike" : "like")} pressed={!!media.liked} onClick={() => void toggleLike(media)}>
        <HeartIcon size={30} color="red" emptyColor="gray" filled={media.liked}/>
    </IconButton>);
}
