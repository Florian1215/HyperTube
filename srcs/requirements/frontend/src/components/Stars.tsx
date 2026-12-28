import React from "react";
import {useLocale, useTranslations} from "next-intl";
import {StarIcon} from "@/components/Icons";

/** From 0 to 5, to the closest half star. */
function roundStars(rating: number) {
    return Math.round(rating * 2) / 2;
}

/** The stars as text, where an icon can't be displayed: "★★★½". */
export function getStarsText(rating: number) {
    const stars = roundStars(rating);

    return "★".repeat(Math.floor(stars)) + (stars % 1 ? "½" : "");
}

/** "Rated 4.23 out of 5", with the comma or the dot of the language. */
export function useRatingLabel() {
    const t = useTranslations("media");
    const locale = useLocale();

    return (rating: number) => t("rated", {rating: rating.toLocaleString(locale, {maximumFractionDigits: 2})});
}

/** A rating out of 5 drawn with stars, 3.5 is three stars and a half. The exact rating is in the title, unless another one is given. */
export default function Stars({rating, size = 14, color = "accent", title}: {rating: number, size?: number, color?: string, title?: string}) {
    const getLabel = useRatingLabel();
    const stars = roundStars(rating);
    const label = title ?? getLabel(rating);

    return (<span role="img" title={label} aria-label={label} className="flex items-center gap-0.5 shrink-0">
        {Array.from({length: Math.floor(stars)}, (_, i) => <StarIcon key={i} size={size} color={color}/>)}
        {stars % 1 > 0 && <span className="overflow-hidden" style={{width: size / 2}}><StarIcon size={size} color={color}/></span>}
    </span>);
}
