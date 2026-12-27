import React, {useState} from "react";
import {useTranslations} from "next-intl";
import {useQueryClient} from "@tanstack/react-query";
import useAuth from "@/contexts/AuthContext";
import useNotification from "@/contexts/NotificationContext";
import {ApiError} from "@/services/apiClient";
import {updateMediaRating} from "@/services/medias.service";
import {StarIcon} from "@/components/Icons";
import LikeButton from "@/components/LikeButton";
import {useHoverEffect} from "@/components/ui/HoverEffect";
import {iMediaDetails} from "@/types/media";
import {tUserColor} from "@/types/user";

const STARS = [1, 2, 3, 4, 5];
const STAR_SIZE = 30;

/** The stars of the user, by halves like on Letterboxd: a click on the current rating removes it. The heart is on their right.
 * Only once the media is watched, except to change what was already given. */
export default function UserRating({media}: {media: iMediaDetails}) {
    const {user} = useAuth();
    const t = useTranslations("media");
    const tError = useTranslations("notifications.error");
    const queryClient = useQueryClient();
    const {addNotification} = useNotification();
    const [hovered, setHovered] = useState<number>();
    // displayed at once, before the answer of the API
    const [sending, setSending] = useState<{rating: number | null}>();
    const rating = sending ? sending.rating : media.user_rating ?? null;

    if (!user || !(media.seen || media.liked || rating !== null))
        return null;

    const rate = async (value: number) => {
        if (sending)
            return;
        const newRating = value === rating ? null : value;
        setHovered(undefined);
        setSending({rating: newRating});
        try {
            const res = await updateMediaRating(media.id, media.type, newRating);
            queryClient.setQueriesData<iMediaDetails>({queryKey: ["media", media.type, String(media.id)]}, (current) => current && {...current, ...res});
        } catch (e) {
            addNotification(tError("failedChangeRating", {error: e instanceof ApiError ? e.message : String(e)}), "error");
        } finally {
            setSending(undefined);
        }
    };

    const displayed = hovered ?? rating ?? 0;

    // xl:pb-5: the same space above and below for the eye, the line of the large title is higher than its letters
    return (<div className="mx-auto pb-4 xl:pb-5 flex items-center gap-4 sm:gap-5">
        {(media.seen || rating !== null) && <div role="group" aria-label={t("yourRating")} className="flex" onPointerLeave={() => setHovered(undefined)}>
            {STARS.map((star) => <Star key={star} star={star} displayed={displayed} rating={rating} color={user.color} onRate={(value) => void rate(value)} onHover={setHovered}/>)}
        </div>}
        <LikeButton media={media}/>
    </div>);
}

/** Follows the mouse, that is hidden over it, like the other icons. */
function Star({star, displayed, rating, color, onRate, onHover}: {star: number, displayed: number, rating: number | null, color: tUserColor, onRate: (value: number) => void, onHover: (value: number) => void}) {
    const t = useTranslations("media");
    const hover = useHoverEffect({shift: 4, scale: 1.15});
    const filled = Math.min(Math.max(displayed - star + 1, 0), 1);

    // the element that receives the mouse doesn't move: the halves stay under it
    return (<div {...hover.handlers} className={`group/hover relative px-0.5 sm:px-1 ${hover.hoverClassName}`}>
        <div {...hover.moveProps} className={`relative ${hover.moveClassName}`}>
            <span className="block opacity-40"><StarIcon size={STAR_SIZE} color="gray"/></span>
            {filled > 0 && <span className="absolute inset-0" style={{clipPath: `inset(0 ${100 - filled * 100}% 0 0)`}}><StarIcon size={STAR_SIZE} color={color}/></span>}
        </div>
        {[star - 0.5, star].map((value) => {
            const label = value === rating ? t("removeRating") : t("rate", {rating: value});

            return (<button key={value} type="button" title={label} aria-label={label} aria-pressed={value === rating} onClick={() => onRate(value)}
                            onPointerEnter={(e) => e.pointerType === "mouse" && onHover(value)}
                            className={`absolute inset-y-0 w-1/2 ${value === star ? "right-0" : "left-0"}`}/>);
        })}
    </div>);
}
