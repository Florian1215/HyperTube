import React, {useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import {useAdminUsers} from "@/services/admin.service";
import {getLetterboxdProfileUrl} from "@/services/letterboxd.service";
import {iAdminUser} from "@/types/admin";
import computeTotalPage from "@/utils/computeTotalPage";
import formatRelativeDate from "@/utils/formatRelativeDate";
import {RetryError} from "@/components/LoadError";
import Pagination from "@/components/ui/Pagination";
import {AdminCell, AdminRow, AdminTable, episodeCode, formatMonthDate, getMediaHref, MediaThumbnail, MediaTitle, UserCell} from "@/components/admin/AdminTable";

/** Every registered user with a quick look at their stats and their last activity. */
export default function AdminUsers() {
    const [index, setIndex] = useState(1);
    const t = useTranslations("adminPanel");
    const {data: users, error, refetch} = useAdminUsers(index);

    if (error && !users)
        return (<RetryError error={error} retryAction={() => void refetch()}/>);

    return (<Pagination currentIndex={index} onClick={setIndex} totalPage={computeTotalPage(users)} variableMT={true}>
        <AdminTable loading={!users} headers={[t("user"), t("joined"), t("watched"), t("social"), t("downloads"), t("lastActivity")]}>
            {users?.results.map((user) => <UserRow key={user.id} user={user}/>)}
        </AdminTable>
    </Pagination>);
}

function Stat({value, label}: {value: number, label: string}) {
    return (<p className="whitespace-nowrap"><span className="font-semibold">{value}</span> <span className="text-gray">{label}</span></p>);
}

function UserRow({user}: {user: iAdminUser}) {
    const t = useTranslations("adminPanel");
    const locale = useLocale();
    const activity = user.last_activity;
    const episode = activity && episodeCode(activity.season_number, activity.episode_number);

    return (<AdminRow>
        <AdminCell>
            <div className="flex flex-col gap-1">
                <UserCell user={user}/>
                {user.email && <p className="text-xs text-gray">{user.email}</p>}
                {user.letterboxd_username && <p className="text-xs text-gray">
                    Letterboxd : <a className="font-semibold hover:text-accent" href={getLetterboxdProfileUrl(user.letterboxd_username)} target="_blank" rel="noopener noreferrer">{user.letterboxd_username}</a>
                </p>}
                <div className="flex flex-wrap gap-x-2 gap-y-1 items-center">
                    {user.is_admin && <span className="text-xs uppercase text-gray">{t("admin")}</span>}
                    {user.can_feature && !user.is_admin && <span className="text-xs uppercase text-gray">{t("canFeature")}</span>}
                    {user.can_set_default_torrent && !user.is_admin && <span className="text-xs uppercase text-gray">{t("canSetDefaultTorrent")}</span>}
                    {!user.is_active && <span className="rounded-media px-1.5 text-xs uppercase font-semibold bg-red text-black">{t("inactive")}</span>}
                </div>
            </div>
        </AdminCell>
        <AdminCell className="whitespace-nowrap">
            <p>{formatMonthDate(user.created_at, locale)}</p>
            <p className="text-xs text-gray">{user.last_login ? t("lastLogin", {date: formatRelativeDate(user.last_login, locale)}) : t("neverLoggedIn")}</p>
        </AdminCell>
        <AdminCell>
            <Stat value={user.movies_watched} label={t("movies")}/>
            <Stat value={user.episodes_watched} label={t("episodes")}/>
            <Stat value={user.watchlist_count} label={t("inWatchlist")}/>
        </AdminCell>
        <AdminCell>
            <Stat value={user.following_count} label={t("following")}/>
            <Stat value={user.followers_count} label={t("followers")}/>
        </AdminCell>
        <AdminCell className="font-semibold">{user.downloads_count}</AdminCell>
        <AdminCell>
            {activity ?
                <div className="flex items-center gap-3">
                    <MediaThumbnail media={activity.media} href={getMediaHref(activity.media, activity.season_number, activity.episode_number)} pourcent={activity.complete ? 100 : activity.pourcent}/>
                    <div className="min-w-0 max-w-56">
                        <MediaTitle title={activity.media.title} episode={episode} href={getMediaHref(activity.media, activity.season_number, activity.episode_number)}/>
                        <p className="text-xs text-gray">{formatRelativeDate(activity.date, locale)}</p>
                    </div>
                </div> :
                <span className="text-gray">—</span>}
        </AdminCell>
    </AdminRow>);
}
