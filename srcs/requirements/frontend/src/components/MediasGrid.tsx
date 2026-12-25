import useAuth from "@/contexts/AuthContext";
import {iMedia} from "@/types/media";
import MediaCard from "@/components/MediaCard";
import {GAP} from "@/utils/spacing";

/** The cards displayed with a limit: 2 in one column, 4 in two, 3 in three. In CSS, to have the right height from the first display. */
const LIMIT_CLASSES = ["", "", "max-md:hidden", "max-md:hidden xl:hidden"];

export default function MediasGrid({mediaSets, setLimit, className, inHistory=false, showEpisode=false, showProgress=true, getLabel} : {mediaSets?: iMedia[], setLimit?: boolean, className?: string, inHistory?: boolean, showEpisode?: boolean, showProgress?: boolean, getLabel?: (media: iMedia) => string | undefined}) {
    const {user} = useAuth();
    const cards: (iMedia | undefined)[] = mediaSets ?? Array(LIMIT_CLASSES.length).fill(undefined);
    const limited = setLimit || !mediaSets;

    return (<div className={`grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 ${GAP} ${className ?? ""}`}>
        {(limited ? cards.slice(0, LIMIT_CLASSES.length) : cards).map((media, i) =>
            <MediaCard key={i} media={media} user={user} className={limited ? LIMIT_CLASSES[i] : ""} inHistory={inHistory} showEpisode={showEpisode} showProgress={showProgress} label={media && getLabel?.(media)}/>)}
    </div>);
}
