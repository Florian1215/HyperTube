import {useCallback, useMemo} from "react";
import {useDebounce} from "use-debounce";
import {useInfiniteItems} from "@/services/medias.service";
import {getViewKey} from "@/components/FriendsActivity";
import {iMedia, iMediaActivity} from "@/types/media";
import {tSearch} from "@/types/utils";
import mergeMedias from "@/utils/mergeMedias";

type tSource = ReturnType<typeof useInfiniteItems>;

function countReadyPages({data, isError, hasNextPage}: Pick<tSource, "data" | "isError" | "hasNextPage">) {
    if (isError || (data && !hasNextPage))
        return Infinity;
    return data?.pages.length ?? 0;
}

function removeDuplicates(medias: iMedia[]) {
    const ids = new Set<string>();
    return medias.filter((media) => {
        const id = "user" in media ? getViewKey(media as iMediaActivity) : `${media.type}-${media.id}`;
        return !ids.has(id) && !!ids.add(id);
    });
}

export default function useSearchMedias(type: tSearch, query: string, enabled: boolean) {
    const isAll = type === "all";
    const [debouncedQuery] = useDebounce(query, 200);
    const main = useInfiniteItems(isAll ? "movies" : type, query, enabled);
    const series = useInfiniteItems("series", query, enabled && isAll);
    const sources = isAll ? [main, series] : [main];

    const mainPages = main.data?.pages;
    const seriesPages = isAll ? series.data?.pages : undefined;
    const readyPages = isAll ? Math.min(countReadyPages(main), countReadyPages(series)) : Infinity;

    const medias = useMemo(() => {
        if ((!mainPages && !seriesPages) || readyPages === 0)
            return undefined;
        const length = Math.min(Math.max(mainPages?.length ?? 0, seriesPages?.length ?? 0), readyPages);
        return removeDuplicates(Array.from({length}, (_, i) =>
            mergeMedias(mainPages?.[i]?.results ?? [], seriesPages?.[i]?.results ?? [], debouncedQuery)).flat());
    }, [mainPages, seriesPages, readyPages, debouncedQuery]);

    const {fetchNextPage: fetchMain, hasNextPage: mainHasNext} = main;
    const {fetchNextPage: fetchSeries, hasNextPage: seriesHasNext} = series;
    const loadMore = useCallback(() => {
        if (mainHasNext)
            void fetchMain({cancelRefetch: false});
        if (isAll && seriesHasNext)
            void fetchSeries({cancelRefetch: false});
    }, [fetchMain, fetchSeries, mainHasNext, seriesHasNext, isAll]);

    const retry = () => sources.filter((source) => source.isError).forEach((source) =>
        void (source.isFetchNextPageError ? source.fetchNextPage({cancelRefetch: false}) : source.refetch()));

    return {
        medias,
        firstPage: readyPages === 0 ? undefined : mainPages?.[0] ?? seriesPages?.[0],
        error: sources.find((source) => source.error)?.error ?? null,
        hasMore: sources.every((source) => !source.isError) && sources.some((source) => source.hasNextPage),
        isLoadingMore: sources.some((source) => source.isFetchingNextPage),
        loadMore,
        retry,
    };
}
