import {useLocale} from "next-intl";

export default function useFormatDate(date?: string) {
    const locale = useLocale();

    // the API gives an empty date when it's unknown
    if (!date)
        return ;

    const formatDate = new Date(date);
    return formatDate.toLocaleDateString(locale, {
        day: "numeric",
        month: "long",
        year: "numeric",
    });
}
