import {useLocale, useTranslations} from "next-intl";
import {tLibrary} from "@/services/users.service";
import {iLibraryMedia} from "@/types/media";
import {EyeIcon} from "@/components/Icons";

/** When the user watched the media, or added it to the watchlist. */
export default function LibraryDate({media, list}: {media: iLibraryMedia, list: tLibrary}) {
    const t = useTranslations("profile.library");
    const locale = useLocale();
    const format = (date: string) => new Date(date).toLocaleDateString(locale, {day: "numeric", month: "short", year: "numeric"});
    const dates = media.views.filter((date) => date !== null).map(format);
    const watched = media.views.length > 0;
    const onlyEpisodes = watched && media.type === "series" && !media.complete;
    // the last view, without its date when it's unknown
    const lastView = watched && !onlyEpisodes && <span className="inline-flex items-center gap-2"><Views count={media.views.length}/>{dates[0]}</span>;
    const notes: string[] = [];

    if (onlyEpisodes)
        notes.push(list === "watchlist" && dates.length > 0 ? `${t("lastEpisode")} : ${dates[0]}` : t("lastEpisode"));
    else
        notes.push(...dates.slice(1));

    // the title of the column is not above the date on the small screens
    const dateLabel = <span className="sm:hidden">{t(`dateColumn.${list}`)} </span>;

    return (<div className="text-xs sm:text-sm text-gray">
        {list === "watchlist" ? <>
            <p className="sm:text-base sm:text-dblack">{dateLabel}{format(media.listed_at)}</p>
            {lastView && <p>{lastView}</p>}
        </> : lastView ? <p className="sm:text-base sm:text-dblack">{lastView}</p> :
            dates[0] ? <p className="sm:text-base sm:text-dblack">{dateLabel}{dates[0]}</p> :
                !watched && media.pourcent > 0 && <p>{t("inProgress")}</p>}
        {notes.map((note, i) => <p key={i}>{note}</p>)}
    </div>);
}

/** An eye, with the number of views at its bottom right when there are several. */
function Views({count}: {count: number}) {
    const t = useTranslations("profile.library");
    const label = t("viewedTimes", {count});

    // the number is out of the layout: the eye is as far from the date with or without it
    return (<span role="img" title={label} aria-label={label} className="relative shrink-0">
        <EyeIcon color="current"/>
        {count > 1 && <span className="absolute left-full -ml-1 -bottom-1 text-[0.625rem] leading-none font-medium">{count}</span>}
    </span>);
}
