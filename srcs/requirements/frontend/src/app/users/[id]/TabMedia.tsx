import {ReactNode, useState} from "react";
import {useSearchParams} from "next/navigation";
import {useTranslations} from "next-intl";
import computeTotalPage from "@/utils/computeTotalPage";
import {GAP} from "@/utils/spacing";
import LibraryList, {LibraryPreload} from "@/app/users/[id]/LibraryList";
import startViewTransition from "@/utils/viewTransition";
import {tLibrary} from "@/services/users.service";
import Pagination from "@/components/ui/Pagination";
import MediasGrid from "@/components/MediasGrid";
import ViewTypeButtons from "@/components/ViewTypeButtons";
import {useUserHistory, useUserLikes, useUserWatchlist} from "@/services/users.service";
import {iUser} from "@/types/user";
import {tMedia, tViewType} from "@/types/utils";
import SmallText from "@/components/ui/SmallText";

/** How long (ms) the grid stays while the list loads. */
const MAX_LIST_WAIT = 800;

/** The buttons to change the view. It's in the URL: kept in the other tabs, and when coming back from a media. */
function Views({user, list, type, grid}: {user: iUser, list: tLibrary, type?: tMedia, grid: ReactNode}) {
    // the list was asked, the grid is still displayed until it's loaded
    const [listAsked, setListAsked] = useState(false);
    const searchParams = useSearchParams();
    const viewType: tViewType = searchParams.get("view") === "list" ? "list" : "grid";
    const listPending = listAsked && viewType === "grid";

    const changeView = (value: tViewType) => {
        setListAsked(value === "list");
        if (value === viewType)
            return;
        startViewTransition("library", value);
        const params = new URLSearchParams(searchParams.toString());
        if (value === "list")
            params.set("view", value);
        else
            params.delete("view");
        // without the router: the page has nothing to ask to the server, the view changes at once
        const query = params.toString();
        window.history.replaceState(null, "", window.location.pathname + (query && `?${query}`));
    };

    const viewButtons = <ViewTypeButtons viewType={listPending ? "list" : viewType} onChange={(value) => value === "list" && viewType === "grid" ? setListAsked(true) : changeView(value)}/>;

    // closer to the tabs than the other sections of the page
    return (<div className="-mt-2 sm:-mt-6 xl:-mt-10">
        {listPending && <LibraryPreload user={user} list={list} type={type} maxWait={MAX_LIST_WAIT} onReady={() => changeView("list")}/>}
        {viewType === "list" ? <LibraryList key={user.id} user={user} list={list} type={type} viewButtons={viewButtons}/> :
            <div className={`flex flex-col ${GAP}`}>
                <div className="flex justify-end">{viewButtons}</div>
                <div data-view="library">{grid}</div>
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
    return (<Views user={user} list="history" type={type} grid={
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
    return (<Views user={user} list="watchlist" grid={
        <Pagination currentIndex={index} onClick={setIndex} totalPage={computeTotalPage(medias)} variableMT={true}>
            <MediasGrid mediaSets={medias?.results}/>
        </Pagination>}/>);
}

export function TabLikes({user}: {user: iUser}) {
    const [index, setIndex] = useState(1);
    const t = useTranslations("profile");
    const {data: medias} = useUserLikes(user.id, index);

    if (user.can_see_history === false)
        return (<SmallText>{t("privateLikes")}</SmallText>);
    if (medias && medias.results.length === 0)
        return (<SmallText>{t("noLikesYet")}</SmallText>);
    return (<Views user={user} list="likes" grid={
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
