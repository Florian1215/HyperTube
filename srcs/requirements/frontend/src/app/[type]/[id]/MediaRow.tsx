import React from "react";
import LoadingImage from "@/components/ui/LoadingImage";
import HoverEffect from "@/components/ui/HoverEffect";
import SmallText from "@/components/ui/SmallText";
import MediaWatchProgress from "@/components/MediaWatchProgress";
import WatchedOverlay from "@/components/WatchedOverlay";
import {openMenuOnTouch} from "@/components/MediaRightClick";
import ExpandableText from "@/components/ui/ExpandableText";
import {Link} from "@/i18n/navigation";
import {iMedia} from "@/types/media";
import {iUser} from "@/types/user";

type tMediaRow = {
    number: number
    title: string
    subtitle: React.ReactNode
    overview: string
    image?: string
    alt: string
    progress: Pick<iMedia, "pourcent" | "complete">
    user?: iUser
    isSelected: boolean
    href?: string
    onClick?: () => void
    menu?: React.ReactNode
    // its place in the list: the rows appear one after the other
    order?: number
    // see utils/clickedMedia.ts
    mediaKey?: string
    onContextMenu?: (e: React.MouseEvent) => void
}

const ROW_DELAY = 40;
/** The rows after it are not on the screen yet: they don't wait longer. */
const MAX_DELAYED_ROWS = 12;

export default function MediaRow({number, title, subtitle, overview, image, alt, progress, user, isSelected, href, onClick, menu, onContextMenu, order, mediaKey}: tMediaRow) {
    const clickable = href !== undefined || onClick !== undefined;
    const titleClassName = `block max-w-full font-semibold text-sm sm:text-lg uppercase truncate text-left ${clickable ? "hover:text-accent" : ""}`;
    const withLink = (children: React.ReactNode) => href !== undefined ? <Link href={href}>{children}</Link> : children;

    return (<tr data-media={mediaKey} className={order !== undefined ? "animate-row-in" : ""} style={order !== undefined ? {animationDelay: `${Math.min(order, MAX_DELAYED_ROWS) * ROW_DELAY}ms`} : undefined}>
        <td className={`w-2 ${isSelected ? "rounded-full bg-accent" : ""}`}>
        </td>
        <td onClick={onClick} onClickCapture={openMenuOnTouch(menu ? onContextMenu : undefined)} className={`font-bold text-xl sm:text-2xl font-wide text-right pr-1 pl-0 sm:pl-4 w-9 sm:w-14 ${clickable ? "hover:cursor-pointer hover:text-accent" : ""}`}>
            {withLink(<span>{number}</span>)}
        </td>
        <td className="px-2 sm:px-4 w-36 sm:w-50 py-2 align-top" onClick={onClick}>
            {menu}
            {withLink(<div className="relative aspect-10/7" onContextMenu={onContextMenu}>
                <HoverEffect className="absolute inset-0" innerClassName="border overflow-hidden rounded-media" scale={1.05}>
                    {image && <LoadingImage className="size-full object-cover" width={200} height={200} src={image} alt={alt}/>}
                    <MediaWatchProgress user={user} media={progress}/>
                    <div className="custom-noise opacity-30"/>
                    <WatchedOverlay complete={progress.complete}/>
                </HoverEffect>
            </div>)}
        </td>
        <td className="align-top pt-5 pb-2">
            {href !== undefined ?
                <Link href={href} title={title} className={titleClassName}>{title}</Link> :
                onClick ?
                <button onClick={onClick} title={title} className={titleClassName}>{title}</button> :
                <span title={title} className={titleClassName}>{title}</span>}
            <SmallText className="text-left">{subtitle}</SmallText>
            <ExpandableText className="text-xs sm:text-sm text-gray leading-tight" lines={2} showBtn={false}>{overview}</ExpandableText>
        </td>
    </tr>);
}

/** Placeholder with the same columns and line heights as a MediaRow. */
export function MediaRowLoading() {
    const bar = (className: string) => <div className={`flex items-center ${className}`}><div className="custom-loading rounded-media"/></div>;

    return (<tr>
        <td className="w-2"/>
        <td className="text-right pr-1 pl-0 sm:pl-4 w-9 sm:w-14">
            {bar("h-7 sm:h-8 w-4 sm:w-5 ml-auto py-1")}
        </td>
        <td className="px-2 sm:px-4 w-36 sm:w-50 py-2 align-top">
            <div className="aspect-10/7 border rounded-media overflow-hidden"><div className="custom-loading"/></div>
        </td>
        <td className="align-top pt-5 pb-2">
            {bar("h-5 sm:h-7 w-1/2 py-0.5 sm:py-1")}
            {bar("h-4 sm:h-5 w-1/4 py-0.5")}
            {bar("h-3.75 sm:h-4.5 w-full py-0.5")}
            {bar("h-3.75 sm:h-4.5 w-2/3 py-0.5")}
        </td>
    </tr>);
}
