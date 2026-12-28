"use client";

import useModal from "@/contexts/ModalContext";
import {useLocale, useTranslations} from "next-intl";
import React from "react";
import ModalLayout from "@/components/layout/ModalLayout";
import {Link} from "@/i18n/navigation";
import ProfilePicture from "@/components/ProfilePicture";
import OpinionBadges from "@/components/OpinionBadges";
import {UserContextMenu} from "@/components/UserRightClick";
import SmallText from "@/components/ui/SmallText";
import Stars from "@/components/Stars";
import {RewatchIcon} from "@/components/Icons";

export default function WatchedByModal() {
    const {activeModal, closeModal} = useModal();
    const t = useTranslations("media");
    const locale = useLocale();

    if (activeModal.type !== "watched-by" || activeModal.watchedBy === undefined)
        return null;

    const views = activeModal.watchedBy
        .flatMap((user) => user.views.map((date, i) => ({user, date, rewatch: i < user.views.length - 1})))
        .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));

    const hasStars = views.some(({user}) => !!user.stars);
    const hasRewatch = views.some(({rewatch}) => rewatch);

    return (<ModalLayout title={t("watchedBy")} onCloseAction={closeModal}>
        <div className="w-full sm:w-md max-h-100 overflow-y-auto divide-y divide-gray">
            {views.map(({user, date, rewatch}, index) => (<UserContextMenu key={index} user={user}><Link href={`/users/${user.id}`} onClick={closeModal} className="flex items-center gap-4 p-2 rounded-media hover:bg-dwhite-light">
                <span className="relative shrink-0">
                    <ProfilePicture size={3} user={user}/>
                    <OpinionBadges user={user}/>
                </span>
                <span className="flex-1 min-w-0 truncate text-left font-semibold">{user.username}</span>
                {/* fixed widths: the stars are aligned from one row to the other. On mobile, the date is under them to leave enough space for the name */}
                <span className="flex flex-col gap-1 w-28 shrink-0 sm:contents">
                    <span className="flex items-center gap-2 sm:gap-4 shrink-0 max-sm:empty:hidden">
                        {hasStars && <span className={`w-19.5 ${user.stars || rewatch ? "" : "max-sm:hidden"}`}>{!!user.stars && <Stars rating={user.stars}/>}</span>}
                        {hasRewatch && <span className={`w-4 ${rewatch ? "" : "max-sm:hidden"}`}>{rewatch && <RewatchIcon color="gray" size={15}/>}</span>}
                    </span>
                    <span className="flex sm:justify-end sm:w-32 shrink-0 whitespace-nowrap max-sm:empty:hidden">{date && <SmallText>{new Date(date).toLocaleDateString(locale, {day: "numeric", month: "long", year: "numeric"})}</SmallText>}</span>
                </span>
            </Link></UserContextMenu>))}
        </div>
    </ModalLayout>);
}
