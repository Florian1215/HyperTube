import {useTranslations} from "next-intl";
import {iUser} from "@/types/user";
import React, {useState} from "react";
import LoadingImage from "@/components/ui/LoadingImage";
import MediaWatchProgress from "@/components/MediaWatchProgress";
import WatchedOverlay from "@/components/WatchedOverlay";
import {getMediaPath} from "@/utils/clickedMedia";
import {getPreviousViewImage} from "@/utils/viewTransition";
import {Link} from "@/i18n/navigation";
import {EyeIcon, RewatchIcon} from "@/components/Icons";
import MediaRightClick from "@/components/MediaRightClick";
import EpisodeLabel from "@/components/EpisodeLabel";
import {TitleMedia} from "@/components/Title";
import {iAxe} from "@/types/utils";
import {iMedia} from "@/types/media";
import formatURL from "@/utils/formatURL";
import useFormatDate from "@/utils/formatDate";
import HoverEffect from "@/components/ui/HoverEffect";

export default function MediaCard({media, user, className, showTitle=true, inHistory=false, showEpisode=false, showProgress=true, label} : {media?: iMedia, user?: iUser, className?: string, showTitle?: boolean, inHistory?: boolean, showEpisode?: boolean, showProgress?: boolean, label?: string}) {
    const t = useTranslations("media");
    const containerClass = "relative aspect-10/7 overflow-hidden border rounded-media";
    const [contextMenu, setContextMenu] = useState<iAxe>();
    const [previousImage] = useState(() => media && getPreviousViewImage(getMediaPath(media)));
    const watchedAt = useFormatDate(media?.watched_at);

    const handleContextMenu = (e: React.MouseEvent<HTMLAnchorElement>) => {
        e.preventDefault();

        setContextMenu({
            x: e.clientX,
            y: e.clientY,
        });
    };

    if (!media) {
        return (<div className={containerClass}>
            <div className="custom-loading"/>
        </div>);
    }

    const episode = (inHistory || showEpisode) ? media.episode : undefined;

    return (<Link href={formatURL(media, episode)} data-media={getMediaPath(media)} className={`block relative w-full aspect-10/7 group hover:z-10 ${className}`}
                  onContextMenu={handleContextMenu}>
        {user && media && <MediaRightClick user={user} media={media} contextMenu={contextMenu} setContextMenu={setContextMenu}
            seasonNumber={episode?.season_number}
            episodeNumber={episode?.episode_number}/>}
        <HoverEffect className="absolute inset-0" innerClassName="overflow-hidden border rounded-media" disabled={!!contextMenu}>
            <LoadingImage key={episode?.poster_url || media.backdrop_url} placeholderSrc={previousImage} className="size-full object-cover transition-transform duration-200"
                   width={1000} height={1000} src={episode?.poster_url || media.backdrop_url} alt={t("posterAlt", {title: media.title})} loading="eager"
            />
            {showProgress && <MediaWatchProgress user={user} media={media} />}
            <div className="absolute inset-0 p-4 flex items-end">
                <div className="custom-noise" />
                <div className={`bg-gradient transition-opacity duration-700 ${media.complete && showProgress ? "opacity-0" : ""}`}/>
                <WatchedOverlay key={getMediaPath(media)} complete={media.complete && showProgress}/>
                {showTitle &&
                    <div className="w-full z-10 text-white text-center">
                        {label && <p className="text-xs opacity-70 truncate">{label}</p>}
                        {episode && <EpisodeLabel season={episode.season_number} episode={episode.episode_number}/>}
                        <TitleMedia media={media} tag="h3" clickable={true} white={true} className="pl-[8%] justify-center" expClassName="xl:text-xl text-xl"/>
                    </div>}
            </div>
            {inHistory && media.watched_at && <div className="hidden group-hover:flex absolute items-center top-1 right-2 z-10 gap-2">
                {media.rewatch ? <RewatchIcon color="white"/> : <EyeIcon size={20} color="white"/>}
                <p className="text-white text-sm font-bold">{watchedAt}</p>
            </div>}
        </HoverEffect>
    </Link>);
}
