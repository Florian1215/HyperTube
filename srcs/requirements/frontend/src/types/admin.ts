import {iUser} from "@/types/user";
import {tMedia} from "@/types/utils";

export type tDownloadStatus = "not-downloaded" | "downloading" | "transcoding" | "completed" | "error";

export type tDownloadSort = "media" | "user" | "date" | "size" | "status";

export interface iDownloadList {
    sort: tDownloadSort
    order: "asc" | "desc"
    type?: tMedia
}

export interface iAdminMedia {
    id: number
    type: tMedia
    title: string
    year: string
    backdrop_url: string
}

export interface iAdminDownload {
    kind: "download"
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
    is_imported: boolean
    watched_pourcent: number
    seen_at: string | null
    started_view: number | null
    launch: "launched" | "waiting" | "left" | null
    left_after: number | null
    played_seconds: number | null
    is_watching: boolean
    is_preview: boolean
}

export interface iAdminView {
    id: number
    user: iUser
    watched_pourcent: number
    seen_at: string
    is_watching: boolean
}

export interface iAdminViewedDownload extends iAdminDownload {
    views: iAdminView[]
}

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
