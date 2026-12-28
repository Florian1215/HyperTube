import React from "react";
import {useLocale, useTranslations} from "next-intl";
import {StarIcon} from "@/components/Icons";

/** The stars as text, where an icon can't be displayed: "★★★½", to the closest half star. */
export function getStarsText(rating: number) {
    const stars = Math.round(rating * 2) / 2;

    return "★".repeat(Math.floor(stars)) + (stars % 1 ? "½" : "");
}

/** "Rated 4.23 out of 5", with the comma or the dot of the language. */
export function useRatingLabel() {
    const t = useTranslations("media");
    const locale = useLocale();

    return (rating: number) => t("rated", {rating: rating.toLocaleString(locale, {maximumFractionDigits: 2})});
}

/** A rating out of 5 drawn with stars. The last one is cut from its left: 3.2 is three stars and the first 20% of another one. The exact rating is in the title, unless another one is given. */
export default function Stars({rating, size = 14, color = "accent", title, className = "gap-0.5"}: {rating: number, size?: number, color?: string, title?: string, className?: string}) {
    const getLabel = useRatingLabel();
    // in tenths, like the number displayed next to the ratings of TMDB
    const tenths = Math.round(rating * 10);
    const lastStar = (tenths % 10) / 10;
    const label = title ?? getLabel(rating);

    return (<span role="img" title={label} aria-label={label} className={`flex items-center shrink-0 ${className}`}>
        {Array.from({length: Math.floor(tenths / 10)}, (_, i) => <StarIcon key={i} size={size} color={color}/>)}
        {lastStar > 0 && <span className="overflow-hidden" style={{width: size * lastStar}}><StarIcon size={size} color={color}/></span>}
    </span>);
}
