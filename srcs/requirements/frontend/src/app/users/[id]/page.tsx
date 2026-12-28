"use client";

import React, {useState} from "react";
import {PAGE_PX} from "@/utils/spacing";
import LoadError, {isPageError} from "@/components/LoadError";
import {useUser, useUserHistory, useUserWatchlist} from "@/services/users.service";
import {useProfileComments} from "@/services/comments.service";
import {useParams, useSearchParams} from "next/navigation";
import {useLocale, useTranslations} from "next-intl";
import {usePathname, useRouter} from "@/i18n/navigation";
import {tTab} from "@/types/utils";
import useAuth from "@/contexts/AuthContext";
import {TabMovies, TabSeries, TabWatchlist} from "@/app/users/[id]/TabMedia";
import TabComments from "@/app/users/[id]/TabComments";
import ProfilePicture from "@/components/ProfilePicture";
import Tabs from "@/components/ui/Tabs";
import MediasGrid from "@/components/MediasGrid";
import FollowButton from "@/components/FollowButton";
import PageMeta from "@/components/PageMeta";
import {UserContextMenu} from "@/components/UserRightClick";
import useModal from "@/contexts/ModalContext";
import {LetterboxdIcon, UpRightArrowIcon} from "@/components/Icons";
import {getLetterboxdProfileUrl, useLetterboxd} from "@/services/letterboxd.service";

const PAGE_CLASSNAME = `flex flex-col gap-6 sm:gap-12 xl:gap-16 ${PAGE_PX} mt-8 sm:mt-12`;

const tabs: tTab = [{name: "movies", comp: TabMovies}, {name: "series", comp: TabSeries}, {name: "watchlist", comp: TabWatchlist}, {name: "comments", comp: TabComments}];

export default function Page() {
    const params = useParams();
    const userId = params.id as string;
    const searchParams = useSearchParams();
    const router = useRouter();
    const pathname = usePathname();
    const [activeTab, setActiveTab] = useState<number>(Math.max(tabs.findIndex((tab) => tab.name === searchParams.get("tab")), 0));
    const t = useTranslations("profile.tabs");
    const tProfile = useTranslations("profile");
    const tMeta = useTranslations("meta");
    const locale = useLocale();
    const {user: authUser, loading} = useAuth();
    const {openModal} = useModal();
    const {data: user, error, refetch} = useUser(userId, !loading, authUser?.id);
    const meta = <PageMeta title={user?.username ?? tMeta("user")} description={user ? tMeta("userDescription", {username: user.username}) : undefined}/>;
    const {data: movies} = useUserHistory(user?.id, "movies");
    const {data: series} = useUserHistory(user?.id, "series");
    const {data: watchlist} = useUserWatchlist(user?.id);
    const {data: comments} = useProfileComments(user?.id, 1);
    const counts: Record<string, number | undefined> = {movies: movies?.count, series: series?.count, watchlist: watchlist?.count, comments: comments?.count};

    if (isPageError(error, user))
        return (<>{meta}<LoadError error={error} translation="User" retryAction={() => void refetch()}/></>);
    if (!user)
        return (<>{meta}<UserPageLoading isSelf={String(authUser?.id) === userId} tabNames={tabs.map((tab) => t(tab.name))} activeTab={activeTab}/></>);

    const ActiveTab = tabs[activeTab].comp;
    const memberSince = new Intl.DateTimeFormat(locale, {day: "2-digit", month: "2-digit", year: "numeric"}).format(new Date(user.created_at)).replace(/[\/-]/g, ".");

    const switchTab = (tabIdx: number) => {
        if (activeTab !== tabIdx) {
            const params = new URLSearchParams(searchParams.toString());
            params.set("tab", tabs[tabIdx].name);
            router.push(`${pathname}?${params.toString()}`);
            setActiveTab(tabIdx);
        }
    }

    return (<div className={PAGE_CLASSNAME}>
        {meta}
        <div className="flex flex-col gap-4 items-center mb-6">
            <UserContextMenu user={user}><div className="flex items-center gap-6 justify-center">
                <ProfilePicture user={user} size={1}/>
                <div className="flex flex-col items-start">
                    <h3>{user.username}</h3>
                    <p className="uppercase mb-1">{tProfile("memberSince", {date: memberSince})}</p>
                    <div className="flex gap-4 text-sm">
                        {(["following", "followers"] as const).map((list) =>
                            <button key={list} className="hover:text-accent cursor-pointer font-light capitalize"
                                    onClick={() => openModal({type: "follows", follows: {user, list}})}>
                                {tProfile(list, {count: (list === "following" ? user.following_count : user.followers_count) ?? 0})}
                            </button>)}
                    </div>
                    {authUser?.id === user.id && <LetterboxdLink userId={user.id}/>}
                </div>
            </div></UserContextMenu>
            <FollowButton user={user} className="w-32"/>
        </div>
        <Tabs tabs={tabs.map((tab) => t(tab.name))} counts={tabs.map((tab) => counts[tab.name])} activeTab={activeTab} onChange={switchTab}/>
        <ActiveTab user={user}/>
        <div />
    </div>);
}

/** The Letterboxd account of the user, only on their own profile. Nothing when it isn't connected. */
function LetterboxdLink({userId}: {userId: number}) {
    const {data: account} = useLetterboxd(userId);

    if (!account?.username)
        return null;
    // the arrow is out of the layout: nothing moves when it appears
    return (<a className="group relative mt-1 flex items-center gap-1.5 text-sm font-light hover:text-accent animate-fade-in" title="Letterboxd"
               href={getLetterboxdProfileUrl(account.username)} target="_blank" rel="noopener noreferrer">
        <LetterboxdIcon className="h-2.5 w-auto shrink-0"/>
        {account.username}
        <span className="absolute left-full inset-y-0 ml-1 flex items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"><UpRightArrowIcon size={8} color="current"/></span>
    </a>);
}

/** Same layout as the loaded profile: picture, username, member since, follows, follow button, tabs and the media grid. */
function UserPageLoading({isSelf, tabNames, activeTab}: {isSelf: boolean, tabNames: string[], activeTab: number}) {
    return (<div className={PAGE_CLASSNAME}>
        <div className="flex flex-col gap-4 items-center mb-6">
            <div className="flex items-center gap-6 justify-center">
                <div className="size-20 sm:size-26 rounded-full border overflow-hidden shrink-0"><div className="custom-loading"/></div>
                <div className="flex flex-col items-start gap-2">
                    <div className="h-9 sm:h-14 w-40 sm:w-56"><div className="custom-loading rounded-media"/></div>
                    <div className="h-4 sm:h-5 w-36 sm:w-44"><div className="custom-loading rounded-media"/></div>
                    <div className="h-4 w-32"><div className="custom-loading rounded-media"/></div>
                </div>
            </div>
            {!isSelf && <div className="h-8 w-32"><div className="custom-loading rounded-media"/></div>}
        </div>
        <Tabs tabs={tabNames} activeTab={activeTab} onChange={() => {}}/>
        <MediasGrid/>
        <div />
    </div>);
}
