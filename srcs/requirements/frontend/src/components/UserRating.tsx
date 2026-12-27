import React from "react";
import {useTranslations} from "next-intl";
import useAuth from "@/contexts/AuthContext";
import {HeartIcon, StarIcon} from "@/components/Icons";
import {iMediaDetails} from "@/types/media";

const STARS = [1, 2, 3, 4, 5];
const STAR_SIZE = 30;

/** The stars and the heart given by the user on Letterboxd, only displayed: the API returns none without a connected account. */
export default function UserRating({media}: {media: iMediaDetails}) {
    const {user} = useAuth();
    const t = useTranslations("media");
    const rating = media.user_rating ?? null;

    if (!user || (rating === null && !media.liked))
        return null;

    // xl:pb-5: the same space above and below for the eye, the line of the large title is higher than its letters
    return (<div className="mx-auto pb-4 xl:pb-5 flex items-center gap-4 sm:gap-5">
        {rating !== null && <div role="img" title={t("yourRating")} aria-label={`${t("yourRating")} · ${t("rated", {rating})}`} className="flex gap-1 sm:gap-2">
            {STARS.map((star) => {
                const filled = Math.min(Math.max(rating - star + 1, 0), 1);

                return (<span key={star} className="relative">
                    <span className="block opacity-40"><StarIcon size={STAR_SIZE} color="gray"/></span>
                    {filled > 0 && <span className="absolute inset-0" style={{clipPath: `inset(0 ${100 - filled * 100}% 0 0)`}}><StarIcon size={STAR_SIZE} color={user.color}/></span>}
                </span>);
            })}
        </div>}
        {media.liked && <span title={t("liked")}><HeartIcon size={STAR_SIZE} color="red" filled={true}/></span>}
    </div>);
}
