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
import {RewatchIcon, StarIcon} from "@/components/Icons";

export default function WatchedByModal() {
    const {activeModal, closeModal} = useModal();
    const t = useTranslations("media");
    const locale = useLocale();

    if (activeModal.type !== "watched-by" || activeModal.watchedBy === undefined)
        return null;

    const views = activeModal.watchedBy
        .flatMap((user) => user.views.map((date, i) => ({user, date, rewatch: i < user.views.length - 1})))
        .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));

    return (<ModalLayout title={t("watchedBy")} onCloseAction={closeModal}>
        <div className="w-full sm:w-md max-h-100 overflow-y-auto divide-y divide-gray">
            {views.map(({user, date, rewatch}, index) => (<UserContextMenu key={index} user={user}><Link href={`/users/${user.id}`} onClick={closeModal} className="flex items-center gap-4 p-2 rounded-media hover:bg-dwhite-light">
                <span className="relative shrink-0">
                    <ProfilePicture size={3} user={user}/>
                    <OpinionBadges user={user}/>
                </span>
                <span className="flex-1 min-w-0 truncate text-left font-semibold">{user.username}</span>
                {!!user.stars && <span title={t("rated", {rating: user.stars})} className="flex items-center gap-1 text-sm font-medium">{user.stars}<StarIcon size={14} color="accent"/></span>}
                {rewatch && <span className="mt-0.5"><RewatchIcon color="gray" size={15}/></span>}
                {date && <SmallText>{new Date(date).toLocaleDateString(locale, {day: "numeric", month: "long", year: "numeric"})}</SmallText>}
            </Link></UserContextMenu>))}
        </div>
    </ModalLayout>);
}
