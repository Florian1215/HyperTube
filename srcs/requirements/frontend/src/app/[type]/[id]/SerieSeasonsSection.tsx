import React, {useState} from "react";
import Title from "@/components/Title";
import {iEpisode, iSerieDetails} from "@/types/serie";
import {useSeason} from "@/services/series.service";
import LoadingImage from "@/components/ui/LoadingImage";
import {useLocale, useTranslations} from "next-intl";
import SmallText from "@/components/ui/SmallText";
import useFormatDate from "@/utils/formatDate";
import useAuth from "@/contexts/AuthContext";
import MediaRightClick from "@/components/MediaRightClick";
import MediaWatchProgress from "@/components/MediaWatchProgress";
import WatchedOverlay from "@/components/WatchedOverlay";
import {iAxe, iWatchEpisode} from "@/types/utils";
import {iUser} from "@/types/user";
import ExpandableText from "@/components/ui/ExpandableText";
import HorizontalScroll from "@/components/ui/HorizontalScroll";
import RadioButton from "@/components/ui/Button/RadioButton";
import {PAGE_PX} from "@/utils/spacing";
import MediaRow, {MediaRowLoading} from "@/app/[type]/[id]/MediaRow";
import {getEpisodeKey} from "@/utils/clickedMedia";
import formatReleaseDate from "@/utils/formatReleaseDate";

/** Taller on tablets, where the section takes the whole width. */
const POSTER_HEIGHT = "h-50 md:h-80 xl:pointer-fine:h-50";

export default function SerieSeasonsSection({serie, watchedEpisode, setWatchedEpisode}: {serie: iSerieDetails, watchedEpisode: iWatchEpisode, setWatchedEpisode: (val: iWatchEpisode) => void}) {
    const t = useTranslations("serie");
    const [selectedSeasonNB, setSelectedSeasonNB] = useState(watchedEpisode.season - 1);
    const {data: season} = useSeason(serie.id, selectedSeasonNB + 1);
    const sameDate = season && season.episodes.length > 1 ? season.episodes[0].release_date === season.episodes[season.episodes.length - 1].release_date : false;
    const {user} = useAuth();
    const [contextMenu, setContextMenu] = useState<iAxe>();
    const locale = useLocale();


    const handleClick = (newVal: iWatchEpisode) => {
        setWatchedEpisode({runtime: newVal.runtime, episode: newVal.episode, season: newVal.season});
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
        e.preventDefault();

        setContextMenu({
            x: e.clientX,
            y: e.clientY,
        });
    };

    return (<div className={`w-full ${PAGE_PX} xl:pointer-fine:mx-auto xl:pointer-fine:px-0 xl:pointer-fine:max-w-2xl`}>
        <Title title={t("seasons")} tag="h2" exp={serie.number_of_seasons}/>
        <div className="my-3 sm:my-4">
            <HorizontalScroll className="gap-2">
                {Array.from({length: serie.number_of_seasons}, (_, i) => <RadioButton key={i} selected={selectedSeasonNB === i} onClick={() => setSelectedSeasonNB(i)}>{t("seasonNumber", {number: i + 1})}</RadioButton>)}
            </HorizontalScroll>
        </div>
        {season ? <div>
            <div>
                <div className={`relative border ${POSTER_HEIGHT} rounded-media overflow-hidden`} onContextMenu={handleContextMenu}>
                    {user && <MediaRightClick user={user} media={serie} progress={season} seasonNumber={season.season_number} contextMenu={contextMenu} setContextMenu={setContextMenu}/>}
                    <LoadingImage key={season.poster_url} width={672} height={200} className="size-full object-cover" src={season.poster_url} alt={t("altSeason", {season: season.season_number, title: serie.title})}/>
                    <MediaWatchProgress user={user} media={season}/>
                    <div className="custom-noise"/>
                    <WatchedOverlay key={season.id} complete={season.complete}/>
                </div>
                <div className="flex items-end pb-2 pt-4 gap-4">
                    <h4>{t("episodesCount", {count: season.episodes.length})}</h4>
                    <SmallText className="text-right">{sameDate ? formatReleaseDate(season, locale) : season?.release_date.slice(0, 4)}</SmallText>
                </div>
                <div className="mb-4">
                    <ExpandableText key={season.id} lines={2} className="text-sm text-gray"  showBtn={false}>{season.overview}</ExpandableText>
                </div>
            </div>
            <table className="w-full table-fixed">
                <tbody>
                    {season.episodes.map((episode, index) => <Episode key={episode.id} order={index} episode={episode} serie={serie} seasonNumber={season.season_number} user={user} altPoster={t("altEpisode", {episode: episode.episode_number, season: season.season_number, title: serie.title})} showDate={!sameDate} watchedEpisode={watchedEpisode} handleClick={handleClick}/>)}
                </tbody>
            </table>
        </div> : <div>
            <div className={`border ${POSTER_HEIGHT} rounded-media overflow-hidden`}>
                <div className="custom-loading"/>
            </div>
            <div className="flex items-end pb-2 pt-4 gap-4">
                <div className="h-12 w-40 py-1"><div className="custom-loading rounded-media"/></div>
            </div>
            <div className="mb-4">
                <div className="h-5 py-0.5"><div className="custom-loading rounded-media"/></div>
                <div className="h-5 py-0.5 w-2/3"><div className="custom-loading rounded-media"/></div>
            </div>
            <table className="w-full table-fixed">
                <tbody>
                    {Array.from({length: 4}, (_, i) => <MediaRowLoading key={i}/>)}
                </tbody>
            </table>
        </div>}
    </div>);
}

function Episode({order, episode, serie, seasonNumber, user, altPoster, showDate, watchedEpisode, handleClick}: {order: number, episode: iEpisode, serie: iSerieDetails, seasonNumber: number, user?: iUser, altPoster: string, showDate: boolean, watchedEpisode: iWatchEpisode, handleClick: (val: iWatchEpisode) => void}) {
    const t = useTranslations("serie");
    const formattedReleaseDate = useFormatDate(episode.release_date);
    const [contextMenu, setContextMenu] = useState<iAxe>();
    const currentEpisode = {runtime: episode.complete ? 0 : episode.progress, episode: episode.episode_number, season: seasonNumber};

    const handleContextMenu = (e: React.MouseEvent) => {
        e.preventDefault();

        setContextMenu({
            x: e.clientX,
            y: e.clientY,
        });
    };

    return (<MediaRow mediaKey={getEpisodeKey(serie.id, seasonNumber, episode.episode_number)} order={order} number={episode.episode_number} title={episode.name} overview={episode.overview} image={episode.poster_url} alt={altPoster}
                      subtitle={t("minutes", {runtime: episode.runtime}) + (showDate && formattedReleaseDate ? ` - ${formattedReleaseDate}` : "")}
                      progress={episode} user={user} isSelected={episode.episode_number === watchedEpisode.episode && seasonNumber === watchedEpisode.season}
                      onClick={() => handleClick(currentEpisode)} onContextMenu={handleContextMenu}
                      menu={user && <MediaRightClick user={user} media={serie} progress={episode} seasonNumber={seasonNumber} episodeNumber={episode.episode_number} contextMenu={contextMenu} setContextMenu={setContextMenu}/>}/>);
}
