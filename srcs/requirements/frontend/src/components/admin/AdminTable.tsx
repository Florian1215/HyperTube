import React from "react";
import {useTranslations} from "next-intl";
import {Link} from "@/i18n/navigation";
import LoadingImage from "@/components/ui/LoadingImage";
import HoverEffect from "@/components/ui/HoverEffect";
import ProfilePicture from "@/components/ProfilePicture";
import WatchedOverlay from "@/components/WatchedOverlay";
import {iAdminMedia} from "@/types/admin";
import {iUser} from "@/types/user";

const LOADING_ROWS = 6;

export function AdminTable({headers, children, loading, grouped = false}: {headers: React.ReactNode[], children: React.ReactNode, loading: boolean, grouped?: boolean}) {
    return (<div className="w-full overflow-x-auto">
        <table className={`w-full min-w-3xl text-left border-separate ${grouped && !loading ? "border-spacing-0" : "border-spacing-y-2"}`}>
            <thead>
                <tr>{headers.map((header, i) => <th key={i} className="font-condensed uppercase tracking-wide text-lg sm:text-xl font-normal px-3 pb-1 whitespace-nowrap">{header}</th>)}</tr>
            </thead>
            <tbody>
                {loading ?
                    [...Array(LOADING_ROWS)].map((_, i) => <tr key={i}>
                        <td colSpan={headers.length} className="h-16 sm:h-20"><div className="custom-loading rounded-media"/></td>
                    </tr>) :
                    children}
            </tbody>
        </table>
    </div>);
}

export function AdminRow({children, isFirst = true, isLast = true}: {children: React.ReactNode, isFirst?: boolean, isLast?: boolean}) {
    const topClassName = isFirst ? "[&>td:first-child]:rounded-tl-media [&>td:last-child]:rounded-tr-media" : "";
    const bottomClassName = isLast ? "[&>td:first-child]:rounded-bl-media [&>td:last-child]:rounded-br-media" : "";

    return (<tr className={`[&>td]:bg-dwhite-light/40 ${topClassName} ${bottomClassName}`}>{children}</tr>);
}

export function AdminCell({children, className = ""}: {children?: React.ReactNode, className?: string}) {
    return (<td className={`px-3 py-2 align-middle text-sm ${className}`}>{children}</td>);
}

export function MediaThumbnail({media, href, pourcent = 0}: {media: iAdminMedia, href: string, pourcent?: number}) {
    const t = useTranslations("adminPanel");

    return (<Link href={href} title={pourcent > 0 ? t("watchedPourcent", {pourcent}) : undefined} className="block relative w-24 sm:w-32 aspect-video shrink-0 group hover:z-10">
        <HoverEffect className="absolute inset-0" innerClassName="overflow-hidden border rounded-media">
            {media.backdrop_url ?
                <LoadingImage className="size-full object-cover" src={media.backdrop_url} alt={media.title} width={256} height={144}/> :
                <div className="size-full bg-gray"/>}
            <WatchedOverlay complete={pourcent >= 100}/>
            {pourcent > 0 && <div className="absolute bottom-0 left-0 h-1.5 rounded-full bg-accent z-10" style={{width: `${pourcent}%`}}/>}
        </HoverEffect>
    </Link>);
}

export function getMediaHref(media: iAdminMedia, season: number | null, episode: number | null) {
    return `/${media.type}/${media.id}` + (episode !== null ? `?season=${season}&episode=${episode}` : "");
}

export function MediaTitle({title, episode, href}: {title: string, episode?: string | null, href: string}) {
    return (<p className="custom-condensed text-2xl sm:text-3xl leading-tight sm:leading-tight truncate" title={title}>
        <Link href={href} className="hover:text-accent">{title}{episode && <span className="font-hairline tracking-normal text-sm sm:text-base ml-2">{episode}</span>}</Link>
    </p>);
}

export function UserCell({user}: {user: iUser | null}) {
    if (!user)
        return (<span className="text-gray">—</span>);
    return (<Link href={`/users/${user.id}`} className="flex items-center gap-2 hover:text-accent w-max">
        <ProfilePicture user={user} size={3}/>
        <span className="font-semibold">{user.username}</span>
    </Link>);
}

export function formatDateTime(date: string, locale: string) {
    return new Date(date).toLocaleString(locale, {day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Paris"});
}

export function formatMonthDate(date: string, locale: string, withTime = false) {
    const parts = new Intl.DateTimeFormat(locale, {day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Paris"})
        .formatToParts(new Date(date));
    const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
    const month = get("month").toLocaleLowerCase(locale).replace(/\.$/, "");

    return `${get("day")} ${month}. ${get("year")}` + (withTime ? ` ${get("hour")}${locale === "fr" ? "h" : ":"}${get("minute")}` : "");
}

export function episodeCode(season: number | null, episode: number | null) {
    if (episode === null)
        return null;
    return `S${String(season ?? 0).padStart(2, "0")}E${String(episode).padStart(2, "0")}`;
}
