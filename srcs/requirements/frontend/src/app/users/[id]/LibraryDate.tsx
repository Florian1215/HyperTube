import {useLocale, useTranslations} from "next-intl";
import {tLibrary} from "@/services/users.service";
import {iLibraryMedia} from "@/types/media";

/** When the user watched the media, added it to the watchlist or liked it. */
export default function LibraryDate({media, list}: {media: iLibraryMedia, list: tLibrary}) {
    const t = useTranslations("profile.library");
    const locale = useLocale();
    const format = (date: string) => new Date(date).toLocaleDateString(locale, {day: "numeric", month: "short", year: "numeric"});
    const dates = media.views.filter((date) => date !== null).map(format);
    const watched = media.views.length > 0;
    const onlyEpisodes = watched && media.type === "series" && !media.complete;
    const date = list !== "history" ? format(media.listed_at) : dates[0];
    const notes: string[] = [];

    // nothing is displayed for an unknown date
    if (onlyEpisodes) {
        if (dates.length > 0)
            notes.push(list !== "history" ? `${t("lastEpisode")} : ${dates[0]}` : t("lastEpisode"));
    } else if (media.views.length > 1)
        notes.push(t("viewedTimes", {count: media.views.length}), ...dates.slice(list !== "history" ? 0 : 1));
    else if (watched && list !== "history")
        notes.push(dates.length > 0 ? t("viewed", {date: dates[0]}) : t("viewedUnknown"));

    return (<div className="text-xs sm:text-sm text-gray">
        {/* the title of the column is not above the date on the small screens */}
        {date ? <p className="sm:text-base sm:text-dblack"><span className="sm:hidden">{t(`dateColumn.${list}`)} </span>{date}</p> :
            !watched && media.pourcent > 0 && <p>{t("inProgress")}</p>}
        {notes.map((note, i) => <p key={i}>{note}</p>)}
    </div>);
}
