import {ReactNode, useState} from "react";
import {useSearchParams} from "next/navigation";
import {useTranslations} from "next-intl";
import {usePathname, useRouter} from "@/i18n/navigation";
import computeTotalPage from "@/utils/computeTotalPage";
import {GAP} from "@/utils/spacing";
import LibraryList from "@/app/users/[id]/LibraryList";
import Pagination from "@/components/ui/Pagination";
import MediasGrid from "@/components/MediasGrid";
import ViewTypeButtons from "@/components/ViewTypeButtons";
import {useUserHistory, useUserWatchlist} from "@/services/users.service";
import {iUser} from "@/types/user";
import {tMedia, tViewType} from "@/types/utils";
import SmallText from "@/components/ui/SmallText";

/** The buttons to change the view. It's in the URL: kept in the other tabs, and when coming back from a media. */
function Views({grid, list}: {grid: ReactNode, list: (viewButtons: ReactNode) => ReactNode}) {
    const searchParams = useSearchParams();
    const router = useRouter();
    const pathname = usePathname();
    const viewType: tViewType = searchParams.get("view") === "list" ? "list" : "grid";

    const changeView = (value: tViewType) => {
        const params = new URLSearchParams(searchParams.toString());
        if (value === "list")
            params.set("view", value);
        else
            params.delete("view");
        router.replace(`${pathname}?${params.toString()}`, {scroll: false});
    };

    const viewButtons = <ViewTypeButtons viewType={viewType} onChange={changeView}/>;

    // closer to the tabs than the other sections of the page
    return (<div className="-mt-2 sm:-mt-6 xl:-mt-10">
        {viewType === "list" ? list(viewButtons) :
            <div className={`flex flex-col ${GAP}`}>
                <div className="flex justify-end">{viewButtons}</div>
                {grid}
            </div>}
    </div>);
}

export default function TabMediaHistory({user, type}: {user: iUser, type: tMedia}) {
    const [index, setIndex] = useState(1);
    const changeIndex = (newIndex: number) => {setIndex(newIndex);}
    const t = useTranslations("profile");
    const {data: watchMedias} = useUserHistory(user.id, type, index);
    const totalPage = computeTotalPage(watchMedias);

    if (user.can_see_history === false)
        return (<SmallText>{t("privateHistory")}</SmallText>);
    if (watchMedias && watchMedias.results.length === 0)
        return (<SmallText>{t("noMediasYet")}</SmallText>);
    return (<Views list={(viewButtons) => <LibraryList key={user.id} user={user} list="history" type={type} viewButtons={viewButtons}/>} grid={
        <Pagination currentIndex={index} onClick={changeIndex} totalPage={totalPage} variableMT={true}>
            <MediasGrid mediaSets={watchMedias?.results} inHistory={true}/>
        </Pagination>}/>);
}

export function TabWatchlist({user}: {user: iUser}) {
    const [index, setIndex] = useState(1);
    const t = useTranslations("profile");
    const {data: medias} = useUserWatchlist(user.id, index);

    if (user.can_see_history === false)
        return (<SmallText>{t("privateWatchlist")}</SmallText>);
    if (medias && medias.results.length === 0)
        return (<SmallText>{t("noWatchlistYet")}</SmallText>);
    return (<Views list={(viewButtons) => <LibraryList key={user.id} user={user} list="watchlist" viewButtons={viewButtons}/>} grid={
        <Pagination currentIndex={index} onClick={setIndex} totalPage={computeTotalPage(medias)} variableMT={true}>
            <MediasGrid mediaSets={medias?.results}/>
        </Pagination>}/>);
}

export function TabMovies({user}: {user: iUser}) {
    return (<TabMediaHistory user={user} type="movies"/>);
}

export function TabSeries({user}: {user: iUser}) {
    return (<TabMediaHistory user={user} type="series"/>);
}
