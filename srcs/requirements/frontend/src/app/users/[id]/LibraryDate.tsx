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
    // the last view next to the eye, without its date when it's unknown. The other ones are smaller, under its date.
    // In the watchlist, the main date is the one of the addition: all the views are small
    const views = watched && !onlyEpisodes && <div className={`grid grid-cols-[auto_auto] items-center w-fit sm:ml-auto text-center sm:text-right ${list === "watchlist" ? "" : "sm:text-dblack"}`}>
        <Views count={media.views.length}/>
        {dates[0] && <p className={`pl-2 ${list === "watchlist" ? "text-[0.6875rem] sm:text-xs" : "text-sm sm:text-base"}`}>{dates[0]}</p>}
        {dates.slice(1).map((date, i) => <p key={i} className="col-start-2 pl-2 text-[0.6875rem] sm:text-xs text-gray">{date}</p>)}
    </div>;

    // the title of the column is not above the date on the small screens
    const dateLabel = <span className="sm:hidden">{t(`dateColumn.${list}`)} </span>;

    return (<div className="text-xs sm:text-sm text-gray">
        {list === "watchlist" ? <>
            <p className="sm:text-base sm:text-dblack">{dateLabel}{format(media.listed_at)}</p>
            {views}
        </> : views ? views :
            dates[0] ? <p className="sm:text-base sm:text-dblack">{dateLabel}{dates[0]}</p> :
                !watched && media.pourcent > 0 && <p>{t("inProgress")}</p>}
        {onlyEpisodes && <p>{list === "watchlist" && dates.length > 0 ? `${t("lastEpisode")} : ${dates[0]}` : t("lastEpisode")}</p>}
    </div>);
}

/** An eye, with the number of views at its bottom right when there are several. */
function Views({count}: {count: number}) {
    const t = useTranslations("profile.library");
    const label = t("viewedTimes", {count});

    // the number is out of the layout: the eye is as far from the date with or without it
    return (<span role="img" title={label} aria-label={label} className="relative shrink-0 leading-none">
        <EyeIcon color="current"/>
        {count > 1 && <span className="absolute left-full -ml-1 -bottom-1 text-[0.625rem] leading-none font-medium">{count}</span>}
    </span>);
}
