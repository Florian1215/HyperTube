import {useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import {Link} from "@/i18n/navigation";
import {useViewedEpisodes} from "@/services/users.service";
import {iUser} from "@/types/user";
import {iLibraryMedia} from "@/types/media";
import {iViewedEpisode} from "@/types/serie";
import formatURL from "@/utils/formatURL";
import {ViewsCount} from "@/app/users/[id]/LibraryDate";
import {RetryError} from "@/components/LoadError";
import MediaWatchProgress from "@/components/MediaWatchProgress";
import WatchedOverlay from "@/components/WatchedOverlay";
import HoverEffect from "@/components/ui/HoverEffect";
import LoadingImage from "@/components/ui/LoadingImage";

function groupBySeason(episodes: iViewedEpisode[]) {
    const seasons = new Map<number, iViewedEpisode[]>();

    episodes.forEach((episode) => seasons.set(episode.season_number, [...(seasons.get(episode.season_number) ?? []), episode]));
    return [...seasons];
}

export default function LibraryEpisodes({user, media, opened}: {user: iUser, media: iLibraryMedia, opened: boolean}) {
    const [requested, setRequested] = useState(opened);
    const {data: episodes, error, refetch} = useViewedEpisodes(user.id, media.id, requested);
    const visible = opened && (!!episodes || !!error);

    if (opened && !requested)
        setRequested(true);
    return (<div inert={!visible} className={`grid transition-[grid-template-rows,opacity] duration-400 ease-in-out motion-reduce:transition-none ${visible ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
        <div className="min-h-0 overflow-hidden">
            {episodes ? <SeasonsList user={user} media={media} episodes={episodes}/> : error && <RetryError error={error} retryAction={() => void refetch()}/>}
        </div>
    </div>);
}

function SeasonsList({user, media, episodes}: {user: iUser, media: iLibraryMedia, episodes: iViewedEpisode[]}) {
    const t = useTranslations("profile.library");
    const tSerie = useTranslations("serie");

    return (<div className="flex flex-col gap-4 pb-6 pl-4 sm:pl-10 xl:pl-16 sm:pr-2">
        {groupBySeason(episodes).map(([season, seasonEpisodes]) => <section key={season}>
            <div className="flex items-center gap-3 py-2">
                <h3 className="uppercase text-xl sm:text-2xl">{season === 0 ? t("specials") : tSerie("seasonNumber", {number: season})}</h3>
                <span className="h-px flex-1 bg-gray"/>
                <span className="text-xs sm:text-sm text-gray">{tSerie("episodesCount", {count: seasonEpisodes.length})}</span>
            </div>
            <ul>
                {seasonEpisodes.map((episode) => <li key={episode.id}><EpisodeRow user={user} media={media} episode={episode}/></li>)}
            </ul>
        </section>)}
    </div>);
}

function EpisodeRow({user, media, episode}: {user: iUser, media: iLibraryMedia, episode: iViewedEpisode}) {
    const tSerie = useTranslations("serie");

    return (<Link href={formatURL(media, episode)} className="group flex items-center gap-3 sm:gap-4 py-2">
        <HoverEffect className="relative w-24 sm:w-36 aspect-3/2 shrink-0" innerClassName="overflow-hidden border rounded-media">
            <LoadingImage className="size-full object-cover" width={320} height={214} src={episode.poster_url || media.backdrop_url}
                          alt={tSerie("altEpisode", {episode: episode.episode_number, season: episode.season_number, title: media.title})}/>
            <div className="custom-noise opacity-30"/>
            <WatchedOverlay complete={episode.pourcent >= 100}/>
            <MediaWatchProgress user={user} media={episode}/>
        </HoverEffect>
        <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 flex-1 min-w-0">
            <p className="flex items-baseline gap-2 flex-1 min-w-0 max-w-full">
                <span className="shrink-0 text-sm text-gray">{episode.episode_number}</span>
                <span className="truncate font-medium group-hover:text-accent">{episode.name}</span>
            </p>
            <EpisodeViews episode={episode}/>
        </div>
    </Link>);
}

function EpisodeViews({episode}: {episode: iViewedEpisode}) {
    const locale = useLocale();
    const dates = episode.views.filter((date) => date !== null);

    if (episode.views.length === 0)
        return null;
    return (<div className="flex items-center gap-3 shrink-0 text-xs sm:text-sm">
        <ViewsCount count={episode.views.length}/>
        <div className="sm:text-right empty:hidden">
            {dates.map((date, i) => <p key={i} className={i > 0 ? "text-gray" : ""}>
                {new Date(date).toLocaleDateString(locale, {day: "numeric", month: "short", year: "numeric"})}
            </p>)}
        </div>
    </div>);
}
