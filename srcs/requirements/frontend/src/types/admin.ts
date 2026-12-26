import {iUser} from "@/types/user";
import {tMedia} from "@/types/utils";

export type tDownloadStatus = "not-downloaded" | "downloading" | "transcoding" | "completed" | "error";

export interface iAdminMedia {
    id: number
    type: tMedia
    title: string
    year: string
    backdrop_url: string
}

export interface iAdminDownload {
    id: string
    media: iAdminMedia
    torrent_title: string
    quality: string
    season_number: number | null
    episode_number: number | null
    requested_by: iUser | null
    language: string
    status: tDownloadStatus
    progress: number
    error: string | null
    size: number | null
    created_at: string
    last_watched_at: string
    /** from a .torrent given to a request, else found automatically */
    is_imported: boolean
    /** by the user who started it, or by the last visitor without an account when it was one */
    watched_pourcent: number
}

/** A subtitle of a download; `offset` is in seconds, later when it's positive. */
export interface iAdminSubtitle {
    file: string
    language: string
    title: string
    forced: boolean
    is_added: boolean
    offset: number
}

export interface iAdminRequestUser extends iUser {
    is_admin: boolean
}

/** A requested movie or season; `id` is the one of its first request. */
export interface iAdminRequest {
    id: number
    media: iAdminMedia
    season_number: number | null
    users: iAdminRequestUser[]
    created_at: string
}

export interface iAdminUser extends iUser {
    email: string
    is_active: boolean
    is_admin: boolean
    can_feature: boolean
    can_set_default_torrent: boolean
    last_login: string | null
    movies_watched: number
    episodes_watched: number
    watchlist_count: number
    following_count: number
    followers_count: number
    downloads_count: number
    letterboxd_username: string | null
    last_activity: {
        date: string
        complete: boolean
        pourcent: number
        media: iAdminMedia
        season_number: number | null
        episode_number: number | null
    } | null
}
