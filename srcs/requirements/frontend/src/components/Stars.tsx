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

const MAX_STARS = 5;

function Star({fill, size, color}: {fill: number, size: number, color: string}) {
    return (<span className="relative shrink-0">
        {fill < 1 && <span className="block opacity-35"><StarIcon size={size} color="gray"/></span>}
        {fill > 0 && <span className={`block overflow-hidden ${fill < 1 ? "absolute inset-y-0 left-0" : ""}`} style={{width: size * fill}}><StarIcon size={size} color={color}/></span>}
    </span>);
}

export default function Stars({rating, size = 14, color = "accent", title, className = "gap-0.5"}: {rating: number, size?: number, color?: string, title?: string, className?: string}) {
    const getLabel = useRatingLabel();
    const label = title ?? getLabel(rating);

    return (<span role="img" title={label} aria-label={label} className={`flex items-center shrink-0 ${className}`}>
        {Array.from({length: MAX_STARS}, (_, i) => <Star key={i} fill={Math.min(Math.max(rating - i, 0), 1)} size={size} color={color}/>)}
    </span>);
}
