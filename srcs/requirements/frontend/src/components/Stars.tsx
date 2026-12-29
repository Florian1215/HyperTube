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

/** The part of the star that is drawn for a quarter: a bit more than 0.25, which is hard to see. */
const QUARTER_WIDTH = 0.35;

/** A rating out of 5 drawn with stars. To the closest quarter: 3.2 is three stars and the left quarter of another one, less than that would not look like a star. The exact rating is in the title, unless another one is given. */
export default function Stars({rating, size = 14, color = "accent", title, className = "gap-0.5"}: {rating: number, size?: number, color?: string, title?: string, className?: string}) {
    const getLabel = useRatingLabel();
    const stars = Math.round(rating * 4) / 4;
    const lastStar = stars % 1;
    const label = title ?? getLabel(rating);

    return (<span role="img" title={label} aria-label={label} className={`flex items-center shrink-0 ${className}`}>
        {Array.from({length: Math.floor(stars)}, (_, i) => <StarIcon key={i} size={size} color={color}/>)}
        {/* a whole number of pixels: what comes after the stars would be placed between two pixels */}
        {lastStar > 0 && <span className="overflow-hidden" style={{width: Math.round(size * (lastStar === 0.25 ? QUARTER_WIDTH : lastStar))}}><StarIcon size={size} color={color}/></span>}
    </span>);
}
