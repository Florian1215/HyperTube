import type {Metadata} from "next";
import {useTranslations} from "next-intl";
import {getLocale, getTranslations} from "next-intl/server";
import Search from "@/components/Search";
import PageMeta from "@/components/PageMeta";
import {linkPreview} from "@/utils/linkPreview";
import {isNamedSearch} from "@/utils/previewTiles";

const QUERY_MAX_LENGTH = 100;
// To change with the look of the image: the messaging apps keep the images by URL
const IMAGE_VERSION = "2";

/** The preview of a link to a search: the search bar and its first results. */
export async function generateMetadata({searchParams}: {searchParams: Promise<Record<string, string | string[] | undefined>>}): Promise<Metadata> {
    const params = await searchParams;
    const get = (name: string) => [params[name]].flat()[0]?.slice(0, QUERY_MAX_LENGTH);
    const locale = await getLocale();
    const t = await getTranslations("meta");
    const query = get("q")?.trim();

    return linkPreview({
        title: query && !isNamedSearch(query) ? `${t("search")} · ${query}` : t("search"),
        description: t("searchDescription"),
        page: {page: "search", type: get("type"), q: query, genre: get("genre"), version: IMAGE_VERSION},
        locale,
    });
}

export default function Page() {
    const t = useTranslations("meta");

    return (<>
        <PageMeta title={t("search")} description={t("searchDescription")}/>
        <Search/>
    </>);
}
