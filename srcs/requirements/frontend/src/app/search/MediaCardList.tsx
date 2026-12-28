import {Link, useRouter} from "@/i18n/navigation";
import {useTranslations} from "next-intl";
import React, {Dispatch, ReactNode, SetStateAction, useState} from "react";
import LoadingText from "@/components/LoadingText";
import {iGenre} from "@/types/genre";
import Button from "@/components/ui/Button/Button";
import LoadingImage from "@/components/ui/LoadingImage";
import HoverEffect from "@/components/ui/HoverEffect";
import {iUser} from "@/types/user";
import MediaWatchProgress from "@/components/MediaWatchProgress";
import WatchedOverlay from "@/components/WatchedOverlay";
import {getMediaPath} from "@/utils/clickedMedia";
import {getPreviousViewImage} from "@/utils/viewTransition";
import GenreTags from "@/components/GenreTags";
import MediaRightClick from "@/components/MediaRightClick";
import {iAxe} from "@/types/utils";
import {iMedia} from "@/types/media";
import formatURL from "@/utils/formatURL";
import {TitleMedia} from "@/components/Title";
import Rating from "@/components/Rating";
import {EXTRA_CELL_CLASS, iExtraColumn} from "@/app/search/MediasList";


export default function MediaCardList({media, user, setFilterGenre, details, date, extras, rating, faded=false} : {extras: {from: iExtraColumn<iMedia>["from"], content: ReactNode}[], rating?: ReactNode, faded?: boolean, media?: iMedia, details?: ReactNode, date?: ReactNode, user?: iUser, setFilterGenre: Dispatch<SetStateAction<iGenre[]>>}) {
    const router = useRouter();
    const t = useTranslations("media");
    const [contextMenu, setContextMenu] = useState<iAxe>();
    const [previousImage] = useState(() => media && getPreviousViewImage(getMediaPath(media)));

    const handleContextMenu = (e: React.MouseEvent<HTMLTableRowElement>) => {
        e.preventDefault();

        setContextMenu({
            x: e.clientX,
            y: e.clientY,
        });
    };

    return (<tr onContextMenu={handleContextMenu} data-media={media && getMediaPath(media)}>
        <td className={`p-2 xl:p-4 transition-opacity ${faded ? "opacity-25" : ""}`}>
            {user && media && <MediaRightClick user={user} media={media} contextMenu={contextMenu} setContextMenu={setContextMenu}/>}
            <HoverEffect className="aspect-3/2 relative" innerClassName="border overflow-hidden rounded-media" disabled={!media || !!contextMenu}>
                <div className="custom-noise"/>
                {!media && (<div className="custom-loading"/>)}
                {media && <Link href={formatURL(media)}>
                    <MediaWatchProgress user={user} media={media}/>
                    <LoadingImage key={media.backdrop_url}
                        placeholderSrc={previousImage} className="size-full object-cover"
                        width={320} height={214} src={media.backdrop_url} alt={t("posterAlt", {title: media.title})}
                    />
                    <WatchedOverlay key={getMediaPath(media)} complete={media.complete}/>
                </Link>}
            </HoverEffect>
        </td>
        <td className={`sm:px-3 ${details ? "py-2" : ""}`}>
            {media ? <Link href={formatURL(media)}>
                    <TitleMedia media={media} clickable={true} tightTruncate={true} className="sm:gap-2"/>
                </Link> :
                <LoadingText/>}
            {details}
        </td>
        <td/>
        <td className="*:hidden lg:*:flex">
            {media && <GenreTags genreIds={media.genres} limit={3} setFilterGenreAction={setFilterGenre}/>}
        </td>
        <td className="*:hidden sm:*:flex">
            {/* on the small tablets, only the number: the title needs the space */}
            {rating !== undefined ? rating : <Rating media={media} starsClassName="hidden md:block"/>}
        </td>
        {extras.map(({from, content}, i) => <td key={i} className={EXTRA_CELL_CLASS[from]}>{content}</td>)}
        {date !== undefined ? <td className="*:hidden sm:*:block text-right">{date}</td> :
            <td className="*:hidden sm:*:inline-block text-right sm:pr-2 xl:pr-4">
                <Button className="px-3" onClick={() => media && router.push(formatURL(media))}>{t("watch")}</Button>
            </td>}
    </tr>);
}
