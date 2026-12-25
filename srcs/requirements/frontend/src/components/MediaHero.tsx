import { useTranslations } from "next-intl";
import React from "react";
import LoadingImage, {PlaceholderImage} from "@/components/ui/LoadingImage";
import {iMedia} from "@/types/media";
import HoverEffect from "@/components/ui/HoverEffect";
import {PAGE_PX} from "@/utils/spacing";

export default function MediaHero({children, media, childrenAction, actionButton, onHoverChange, imageClassName="", placeholderSrc, mediaKey, eager=true}: {children?: React.ReactNode, media?: Pick<iMedia, "title" | "backdrop_url">, childrenAction?: () => React.ReactNode, actionButton?: () => React.ReactNode, onHoverChange?: (hover: boolean) => void, imageClassName?: string, placeholderSrc?: string, mediaKey?: string, eager?: boolean}) {
    const t = useTranslations("media");

    return (<div data-media={mediaKey} className={`${PAGE_PX} min-w-full`}>
        <HoverEffect className="relative aspect-video xl:aspect-21/9" innerClassName="flex flex-col items-center gap-4 border rounded-media overflow-hidden" disabled={!onHoverChange || !media} scale={1.01} onHoverChange={onHoverChange}>
            {media ?
                <LoadingImage key={media.backdrop_url} className={`absolute inset-0 size-full object-cover ${imageClassName}`} placeholderSrc={placeholderSrc}
                    width={1280} height={720} loading={eager ? "eager" : "lazy"}
                    src={media.backdrop_url} alt={t("posterAlt", {title: media.title})}/> :
                <div className="absolute inset-0 size-full">{placeholderSrc ? <PlaceholderImage src={placeholderSrc}/> : <div className="custom-loading"/>}</div>}
            {childrenAction && childrenAction()}
            <div className="absolute inset-0 text-white flex items-end justify-center text-center mx-auto">
                <div className="custom-noise"/>
                <div className="bg-gradient"/>
                {media && actionButton && <div className="animate-fade-in absolute max-w-2/3 bottom-1/20">{actionButton()}</div>}
                {children}
            </div>
        </HoverEffect>
    </div>);
}
