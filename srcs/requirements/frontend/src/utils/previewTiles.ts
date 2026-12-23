import {iMedia, iMediaDetails, iPeople, iPerson, iPersonMedia, PERSON_DEPARTMENT_ROLES, PERSON_ROLES, tPersonMediasResponse} from "@/types/media";
import {tListResponse} from "@/types/api";
import {MEDIA_TYPES, tMedia} from "@/types/utils";
import {fetchApi, getFeatured} from "@/utils/linkPreview";

/** One picture of the image of a link preview, with its title and its year on it. */
export type tPreviewTile = {title: string, year?: string, image?: string | null, portrait?: boolean};

/** The search bar above the pictures: what is searched, or else the placeholder of the bar. */
export type tPreviewSearch = {text: string, placeholder: boolean};
export type tPreview = {tiles: tPreviewTile[], search?: tPreviewSearch};

const MAX_TILES = 4;
const SEARCH_TILES = 3;
const PERSON_MEDIAS = 2;
// The genres are filtered on the popular medias, like on the search page
const GENRE_PAGES = 5;
// Searches with their own endpoint, see medias.service.ts
const LIST_SEARCHES = ["featured", "top-rated", "directstream"];
// Searches about the signed-in user: the bots that read the previews have no account
const PERSONAL_SEARCHES = ["upcoming", "continue to watch", "friends activity"];

export const isNamedSearch = (query: string) => query === "popular" || LIST_SEARCHES.includes(query) || PERSONAL_SEARCHES.includes(query);

function mediaTiles(medias: Pick<iMedia, "id" | "type" | "title" | "year" | "backdrop_url">[] = [], limit = MAX_TILES): tPreviewTile[] {
    const seen = new Set<string>();
    return medias.filter((media) => {
        const key = `${media.type}-${media.id}`;
        return media.backdrop_url && !seen.has(key) && !!seen.add(key);
    }).slice(0, limit).map((media) => ({title: media.title, year: media.year, image: media.backdrop_url}));
}

/** Same filter as the results of the search page */
function isShown(media: iMedia) {
    return !!media.poster_url && !!media.backdrop_url && (media.vote_count > 10 || !media.release_date || new Date(media.release_date) > new Date());
}

async function searchMedias(type: tMedia, query: string, genre: number, locale: string) {
    if (LIST_SEARCHES.includes(query))
        return mediaTiles((await fetchApi<tListResponse<iMedia>>(`${type}/${query}/`, locale))?.results, SEARCH_TILES);

    const search = !query || PERSONAL_SEARCHES.includes(query) ? "popular" : query;
    const medias: iMedia[] = [];
    for (let page = 1; page <= (genre ? GENRE_PAGES : 1) && medias.length < SEARCH_TILES; page++) {
        const list = await fetchApi<tListResponse<iMedia>>(`${type}/?search=${encodeURIComponent(search)}&page=${page}`, locale);
        medias.push(...(list?.results ?? []).filter((media) => isShown(media) && (!genre || media.genres.includes(genre))));
        if (!list?.next)
            break;
    }
    return mediaTiles(medias, SEARCH_TILES);
}

async function searchPeople(query: string, locale: string): Promise<tPreviewTile[]> {
    const people = await fetchApi<tListResponse<iPeople>>(`people/?search=${encodeURIComponent(query)}`, locale);
    return (people?.results ?? []).filter((person) => person.picture).slice(0, SEARCH_TILES)
        .map((person) => ({title: person.name, image: person.picture, portrait: true}));
}

async function personTiles(id: string, locale: string): Promise<tPreviewTile[]> {
    const person = await fetchApi<iPerson>(`people/${id}/`, locale);
    if (!person)
        return [];
    const getMedias = (role: string) => fetchApi<tPersonMediasResponse>(`people/${id}/medias/?role=${role}`, locale);
    const mainRole = PERSON_DEPARTMENT_ROLES[person.department ?? ""] ?? "crew";
    let medias = await getMedias(mainRole);
    const otherRole = PERSON_ROLES.find((role) => (medias?.counts[role] ?? 0) > 0);
    if (!medias?.results.length && otherRole)
        medias = await getMedias(otherRole);
    return [{title: person.name, image: person.picture, portrait: true}, ...mediaTiles(medias?.results as iPersonMedia[] | undefined, PERSON_MEDIAS)];
}

/** The first results of the search. Without any, the popular medias of the same type under an empty search bar. */
async function searchPreview(params: URLSearchParams, locale: string): Promise<tPreview> {
    const typeParam = params.get("type");
    // The users are not shown in the previews
    const type = typeParam === "series" || typeParam === "people" ? typeParam : "movies";
    const query = typeParam === "users" ? "" : (params.get("q") ?? "").trim();
    const search = (text: string, genre = 0) => type === "people" ? searchPeople(text, locale) : searchMedias(type, text, genre, locale);

    let tiles = await search(query, Number(params.get("genre")) || 0);
    const found = tiles.length > 0;
    if (!found)
        tiles = await search("");
    if (query && found && !PERSONAL_SEARCHES.includes(query))
        return {tiles, search: {text: query, placeholder: false}};
    const {default: messages} = await import(`../../messages/${locale}.json`);
    return {tiles, search: {text: messages.search[`${type}SearchPlaceholder`], placeholder: true}};
}

async function pageTiles(params: URLSearchParams, locale: string): Promise<tPreviewTile[]> {
    const page = params.get("page");
    const id = params.get("id") ?? "";
    const type = params.get("type");
    const mediaType = MEDIA_TYPES.find((name) => name === type);

    if (!/^\d+$/.test(id))
        return [];
    if (page === "media" && mediaType) {
        const media = await fetchApi<iMediaDetails>(`${mediaType}/${id}/`, locale);
        return media ? [{title: media.title, year: media.year, image: media.backdrop_url}] : [];
    }
    if (page === "person")
        return personTiles(id, locale);
    // Read without an account: empty unless the user shows their history to everyone
    if (page === "user")
        return mediaTiles((await fetchApi<tListResponse<iMedia>>(`users/${id}/history/`, locale))?.results);
    return [];
}

/** The pictures of the preview of a page: by default the featured medias, or else the popular movies. */
export async function getPreview(params: URLSearchParams, locale: string): Promise<tPreview> {
    if (params.get("page") === "search")
        return searchPreview(params, locale);
    const tiles = await pageTiles(params, locale);
    if (tiles.length)
        return {tiles};
    const featured = mediaTiles(await getFeatured(locale));
    return {tiles: featured.length ? featured : await searchMedias("movies", "", 0, locale)};
}
