import {iMedia, iMediaDetails, iPeople, iPerson, PERSON_DEPARTMENT_ROLES, PERSON_ROLES, tPersonMediasResponse} from "@/types/media";
import {tListResponse} from "@/types/api";
import {iUser, tUserColor} from "@/types/user";
import {MEDIA_TYPES, tMedia} from "@/types/utils";
import {fetchApi, getFeatured} from "@/utils/linkPreview";

/** One picture of the image of a link preview, with its title and its year on it. */
export type tPreviewTile = {title: string, year?: string, image?: string | null, portrait?: boolean};

/** The search bar above the pictures: what is searched, or else the placeholder of the bar. */
export type tPreviewSearch = {text: string, placeholder: boolean};
/** The user above the pictures. color: behind their initials when they have no picture */
export type tPreviewProfile = {name: string, picture: string | null, color: tUserColor, since: string, stats: {label: string, value: number}[]};
/** logo: the logo of the site is above the pictures, like on the home page. person: their picture, on the left of the others */
export type tPreview = {person?: tPreviewTile, tiles: tPreviewTile[], search?: tPreviewSearch, profile?: tPreviewProfile, logo?: boolean};

// Under the search bar or the logo
const CARD_TILES = 3;
// The genres are filtered on the popular medias, like on the search page
const GENRE_PAGES = 5;
// Searches with their own endpoint, see medias.service.ts
const LIST_SEARCHES = ["featured", "top-rated", "directstream"];
// Searches about the signed-in user: the bots that read the previews have no account
const PERSONAL_SEARCHES = ["upcoming", "continue to watch", "friends activity"];

export const isNamedSearch = (query: string) => query === "popular" || LIST_SEARCHES.includes(query) || PERSONAL_SEARCHES.includes(query);

function mediaTiles(medias: Pick<iMedia, "id" | "type" | "title" | "year" | "backdrop_url">[] = [], limit: number): tPreviewTile[] {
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
        return mediaTiles((await fetchApi<tListResponse<iMedia>>(`${type}/${query}/`, locale))?.results, CARD_TILES);

    const search = !query || PERSONAL_SEARCHES.includes(query) ? "popular" : query;
    const medias: iMedia[] = [];
    for (let page = 1; page <= (genre ? GENRE_PAGES : 1) && medias.length < CARD_TILES; page++) {
        const list = await fetchApi<tListResponse<iMedia>>(`${type}/?search=${encodeURIComponent(search)}&page=${page}`, locale);
        medias.push(...(list?.results ?? []).filter((media) => isShown(media) && (!genre || media.genres.includes(genre))));
        if (!list?.next)
            break;
    }
    return mediaTiles(medias, CARD_TILES);
}

async function searchPeople(query: string, locale: string): Promise<tPreviewTile[]> {
    const people = await fetchApi<tListResponse<iPeople>>(`people/?search=${encodeURIComponent(query)}`, locale);
    return (people?.results ?? []).filter((person) => person.picture).slice(0, CARD_TILES)
        .map((person) => ({title: person.name, image: person.picture, portrait: true}));
}

const loadMessages = async (locale: string) => (await import(`../../messages/${locale}.json`)).default;

/** Same format as the pages: 22.11.2026 */
function formatDate(date: string, locale: string) {
    return new Intl.DateTimeFormat(locale, {day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Paris"}).format(new Date(date)).replace(/[/-]/g, ".");
}

/** The picture of a person and three of their medias, in the order of their page. */
async function personPreview(id: string, locale: string): Promise<tPreview | undefined> {
    const person = await fetchApi<iPerson>(`people/${id}/`, locale);
    if (!person)
        return undefined;
    const getMedias = (role: string) => fetchApi<tPersonMediasResponse>(`people/${id}/medias/?role=${role}`, locale);
    let medias = await getMedias(PERSON_DEPARTMENT_ROLES[person.department ?? ""] ?? "crew");
    const otherRole = PERSON_ROLES.find((role) => (medias?.counts[role] ?? 0) > 0);
    if (!medias?.results.length && otherRole)
        medias = await getMedias(otherRole);
    return {person: {title: person.name, image: person.picture, portrait: true}, tiles: mediaTiles(medias?.results, CARD_TILES)};
}

/** The picture of a user, their follows and the last movies they watched, completed with their last series.
 * Read without an account: no media unless the user shows their history to everyone. */
async function userPreview(id: string, locale: string): Promise<tPreview | undefined> {
    const user = await fetchApi<iUser>(`users/${id}/`, locale);
    if (!user)
        return undefined;
    const {profile: messages} = await loadMessages(locale);
    const [movies, series] = user.can_see_history ? await Promise.all(MEDIA_TYPES.map((type) =>
        fetchApi<tListResponse<iMedia>>(`users/${id}/history/?type=${type}`, locale))) : [];
    return {
        tiles: mediaTiles([...(movies?.results ?? []), ...(series?.results ?? [])], CARD_TILES),
        profile: {
            name: user.username,
            picture: user.profile_picture,
            color: user.color,
            since: messages.memberSince.replace("{date}", formatDate(user.created_at, locale)),
            stats: [
                {label: messages.followersTitle, value: user.followers_count ?? 0},
                {label: messages.followingTitle, value: user.following_count ?? 0},
                ...(movies ? [{label: messages.tabs.movies, value: movies.count}] : []),
                ...(series ? [{label: messages.tabs.series, value: series.count}] : []),
            ],
        },
    };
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
    const messages = await loadMessages(locale);
    return {tiles, search: {text: messages.search[`${type}SearchPlaceholder`], placeholder: true}};
}

async function mediaPreview(type: string | null, id: string, locale: string): Promise<tPreview | undefined> {
    const mediaType = MEDIA_TYPES.find((name) => name === type);
    const media = mediaType && await fetchApi<iMediaDetails>(`${mediaType}/${id}/`, locale);
    return media ? {tiles: [{title: media.title, year: media.year, image: media.backdrop_url}]} : undefined;
}

function pagePreview(params: URLSearchParams, locale: string): Promise<tPreview | undefined> | undefined {
    const page = params.get("page");
    const id = params.get("id") ?? "";

    if (page === "search")
        return searchPreview(params, locale);
    if (!/^\d+$/.test(id))
        return undefined;
    if (page === "media")
        return mediaPreview(params.get("type"), id, locale);
    if (page === "person")
        return personPreview(id, locale);
    return page === "user" ? userPreview(id, locale) : undefined;
}

/** The preview of a page: by default the logo and the featured medias, or else the popular movies. */
export async function getPreview(params: URLSearchParams, locale: string): Promise<tPreview> {
    const preview = await pagePreview(params, locale);
    if (preview)
        return preview;
    const featured = mediaTiles(await getFeatured(locale), CARD_TILES);
    return {tiles: featured.length ? featured : await searchMedias("movies", "", 0, locale), logo: true};
}
