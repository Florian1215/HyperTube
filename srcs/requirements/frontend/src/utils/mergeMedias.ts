import {iMedia} from "@/types/media";

function isMoreRelevant(media: iMedia, other: iMedia, query: string) {
    const isExact = media.title.toLowerCase() === query;
    const isOtherExact = other.title.toLowerCase() === query;
    return isExact === isOtherExact ? media.vote_count > other.vote_count : isExact;
}

export default function mergeMedias(movies: iMedia[], series: iMedia[], query: string) {
    const merged: iMedia[] = [];
    let movie = 0;
    let serie = 0;

    while (movie < movies.length && serie < series.length) {
        const serieFirst = query ? isMoreRelevant(series[serie], movies[movie], query) : serie < movie;
        merged.push(serieFirst ? series[serie++] : movies[movie++]);
    }
    return [...merged, ...movies.slice(movie), ...series.slice(serie)];
}
