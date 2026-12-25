/** "today", "3 days ago", "2 weeks ago"... in the given locale. precise: "5 minutes ago" and "2 hours ago" instead of "today". */
export default function formatRelativeDate(date: string | number, locale: string, precise = false) {
    const elapsed = new Date(date).getTime() - Date.now();
    const days = Math.round(elapsed / 86400000);
    const formatter = new Intl.RelativeTimeFormat(locale, {numeric: "auto"});

    if (precise && elapsed > -3600000)
        return formatter.format(Math.min(0, Math.round(elapsed / 60000)), "minute");
    if (precise && elapsed > -86400000)
        return formatter.format(Math.round(elapsed / 3600000), "hour");
    if (days > -7)
        return formatter.format(days, "day");
    if (days > -30)
        return formatter.format(Math.round(days / 7), "week");
    if (days > -365)
        return formatter.format(Math.round(days / 30), "month");
    return formatter.format(Math.round(days / 365), "year");
}
