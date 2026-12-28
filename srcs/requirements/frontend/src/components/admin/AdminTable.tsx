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

/** A read-only list of the admin pages; scrolls horizontally on small screens. */
export function AdminTable({headers, children, loading}: {headers: React.ReactNode[], children: React.ReactNode, loading: boolean}) {
    return (<div className="w-full overflow-x-auto">
        <table className="w-full min-w-3xl text-left border-separate border-spacing-y-2">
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

export function AdminRow({children}: {children: React.ReactNode}) {
    // the background is on the cells: on the row, it would ignore their rounded corners
    return (<tr className="[&>td]:bg-dwhite-light/40 [&>td:first-child]:rounded-l-media [&>td:last-child]:rounded-r-media">{children}</tr>);
}

export function AdminCell({children, className = ""}: {children?: React.ReactNode, className?: string}) {
    return (<td className={`px-3 py-2 align-middle text-sm ${className}`}>{children}</td>);
}

/** Same hover effect as the media cards: the image follows the cursor. `pourcent` is what was watched: a bar, and the image is darkened once finished, like in the history. */
export function MediaThumbnail({media, href, pourcent = 0}: {media: iAdminMedia, href: string, pourcent?: number}) {
    const t = useTranslations("adminPanel");

    return (<Link href={href} title={pourcent > 0 ? t("watchedPourcent", {pourcent}) : undefined} className="block relative w-24 sm:w-32 aspect-video shrink-0 group hover:z-10">
        <HoverEffect className="absolute inset-0" innerClassName="overflow-hidden border rounded-media">
            {/* directly in the box of the effect: in a table, Safari ignores a height in % inside another one, and the image takes its full height */}
            {media.backdrop_url ?
                <LoadingImage className="size-full object-cover" src={media.backdrop_url} alt={media.title} width={256} height={144}/> :
                <div className="size-full bg-gray"/>}
            <WatchedOverlay complete={pourcent >= 100}/>
            {pourcent > 0 && <div className="absolute bottom-0 left-0 h-1.5 rounded-full bg-accent z-10" style={{width: `${pourcent}%`}}/>}
        </HoverEffect>
    </Link>);
}

/** The page of a media, with its episode if there's one. */
export function getMediaHref(media: iAdminMedia, season: number | null, episode: number | null) {
    return `/${media.type}/${media.id}` + (episode !== null ? `?season=${season}&episode=${episode}` : "");
}

/** The title of a media in the same font as on the media cards, followed by the code of its episode: a link to its page. */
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

/** Always the time of Paris, on 24 hours, whatever the language and the time zone of the browser. */
export function formatDateTime(date: string, locale: string) {
    return new Date(date).toLocaleString(locale, {day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Paris"});
}

/** "5 sept. 2026", with the time after it if asked ("21h12" in French, "21:12" in the other languages): the month is always in lowercase and followed by a dot. In Paris too. */
export function formatMonthDate(date: string, locale: string, withTime = false) {
    const parts = new Intl.DateTimeFormat(locale, {day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Paris"})
        .formatToParts(new Date(date));
    const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
    // depending on the language and the month, there is already a dot
    const month = get("month").toLocaleLowerCase(locale).replace(/\.$/, "");

    return `${get("day")} ${month}. ${get("year")}` + (withTime ? ` ${get("hour")}${locale === "fr" ? "h" : ":"}${get("minute")}` : "");
}

export function episodeCode(season: number | null, episode: number | null) {
    if (episode === null)
        return null;
    return `S${String(season ?? 0).padStart(2, "0")}E${String(episode).padStart(2, "0")}`;
}
