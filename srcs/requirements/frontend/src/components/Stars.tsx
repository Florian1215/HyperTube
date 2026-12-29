import React from "react";
import {useLocale, useTranslations} from "next-intl";
import {StarIcon} from "@/components/Icons";

export function getStarsText(rating: number) {
    const stars = Math.round(rating * 2) / 2;

    return "★".repeat(Math.floor(stars)) + (stars % 1 ? "½" : "");
}

export function useRatingLabel() {
    const t = useTranslations("media");
    const locale = useLocale();

    return (rating: number) => t("rated", {rating: rating.toLocaleString(locale, {maximumFractionDigits: 2})});
}

const QUARTER_WIDTH = 0.35;

export default function Stars({rating, size = 14, color = "accent", title, className = "gap-0.5"}: {rating: number, size?: number, color?: string, title?: string, className?: string}) {
    const getLabel = useRatingLabel();
    const stars = Math.round(rating * 4) / 4;
    const lastStar = stars % 1;
    const label = title ?? getLabel(rating);

    return (<span role="img" title={label} aria-label={label} className={`flex items-center shrink-0 ${className}`}>
        {Array.from({length: Math.floor(stars)}, (_, i) => <StarIcon key={i} size={size} color={color}/>)}
        {lastStar > 0 && <span className="overflow-hidden" style={{width: Math.round(size * (lastStar === 0.25 ? QUARTER_WIDTH : lastStar))}}><StarIcon size={size} color={color}/></span>}
    </span>);
}
