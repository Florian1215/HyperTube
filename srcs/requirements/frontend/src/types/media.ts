import {tListResponse} from "@/types/api";
import {tMedia} from "@/types/utils";
import {iSmallEpisode, iViewedEpisode} from "@/types/serie";
import {iUser} from "@/types/user";

export interface iMedia {
    id: string
    title: string
    year: string
    poster_url: string
    backdrop_url: string
    genres: number[]
    rating: number
    vote_count: number
    release_date: string
    complete: boolean
    pourcent: number
    type: tMedia
    progress: number
    watched_at: string
    in_watchlist?: boolean
    liked?: boolean
    seen?: boolean
    watch_state?: "watching" | "paused" | null
    episode?: iSmallEpisode
    rewatch?: boolean
    requested?: boolean
    last_watched_at?: string | null
}

export type iWatchedBy = iUser & {watch_count: number, views: (string | null)[], has_comment?: boolean, has_like?: boolean, stars?: number | null};

export interface iMediaActivity extends iMedia {
    user: iUser
    has_comment?: boolean
    has_like?: boolean
    stars?: number | null
}

export interface iLibraryMedia extends iMedia {
    views: (string | null)[]
    watched_episodes: number | null
    number_of_episodes: number | null
    listed_at: string
    episodes?: iViewedEpisode[]
    viewer_watched: boolean
    user_rating: number | null
    owner_rating: number | null
}

export interface iMediaDetails extends iMedia{
    original_title: string
    original_language: string
    budget: number | null
    revenue: number | null
    production_countries: string[]
    production_companies: string[]
    summary: string
    crew: iPeople[]
    cast: iPeople[]
    backdrops_url: string[]
    feature: boolean
    feature_at: string | null
    watched_by: iWatchedBy[]
    to_log_on_letterboxd?: boolean
    user_rating?: number | null
}

export interface iCollectionPart extends iMedia {
    summary: string
}

export interface iCollection {
    id: number | null
    name: string | null
    parts: iCollectionPart[]
}

export interface iPeople {
    id: string
    name: string
    job?: string
    character?: string
    picture?: string
    department?: string | null
    known_for?: Pick<iMedia, "id" | "type" | "title">[]
    watched_count?: number
}

export interface iPerson extends iPeople {
    biography: string
    birthday: string | null
    deathday: string | null
    place_of_birth: string | null
    medias_count: number
}

export const PERSON_ROLES = ["cast", "directing", "writing", "crew"] as const;
export type tPersonRole = (typeof PERSON_ROLES)[number];
export const PERSON_DEPARTMENT_ROLES: Record<string, tPersonRole> = {Acting: "cast", Directing: "directing", Writing: "writing", Creator: "writing"};

export interface iPersonMedia extends iMedia {
    roles: string[]
}

export type tPersonMediasResponse = tListResponse<iPersonMedia> & {counts: Record<tPersonRole, number>};

export interface iTorrent {
    id: string
    title: string
    status: "not-downloaded" | "downloading" | "transcoding" | "completed" | "error"
    quality: string
    size: number
    language: string
    seeders: number
    peers: number
    published_at: string
    is_season_pack: boolean
    is_complete_pack: boolean
    is_default: boolean
    is_selected: boolean
}

export interface iProgress {
    progress: number
    complete: boolean
    pourcent: number
    watched_at: string
    finished?: boolean
}
