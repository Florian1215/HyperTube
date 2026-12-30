"use client";

import React, {useEffect, useRef} from "react";
import {useRouter} from "@/i18n/navigation";
import useAuth from "@/contexts/AuthContext";
import {HISTORY_VISIBILITIES, iToken, iUser, tHistoryVisibility} from "@/types/user";
import useNotification from "@/contexts/NotificationContext";
import {useLocale, useTranslations} from "next-intl";
import Form from "@/components/ui/Form";
import {closeOtherSessions, deleteUser, patchUser, PICTURE_MAX_SIZE_MB, PICTURE_TYPES, postNewPassword, updateOwnActivity, updatePreloadVideos, uploadProfilePicture} from "@/services/users.service";
import useModal from "@/contexts/ModalContext";
import useApiMutation from "@/hooks/useApiMutation";
import ProfilePicture from "@/components/ProfilePicture";
import TextButton from "@/components/ui/Button/TextButton";
import PageMeta from "@/components/PageMeta";
import RadioButton from "@/components/ui/Button/RadioButton";
import SmallText from "@/components/ui/SmallText";
import IconToggle from "@/components/ui/IconToggle";
import {DownloadIcon, EyeIcon} from "@/components/Icons";
import {useQueryClient} from "@tanstack/react-query";
import {MEDIA_TYPES} from "@/types/utils";
import {SEARCH_FRIENDS} from "@/services/medias.service";
import LetterboxdSection from "@/app/settings/LetterboxdSection";

export default function Page() {
    const {user, loading, updateUser} = useAuth();
    const router = useRouter();
    const t = useTranslations("settings");
    const tMeta = useTranslations("meta");
    const meta = <PageMeta title={tMeta("settings")} description={tMeta("settingsDescription")}/>;

    useEffect(() => {
        if (!user && !loading)
            router.push("/");
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, loading]);

    if (!user)
        return meta;

    return (<div className="flex flex-col items-center mt-12 pb-16 px-4">
        {meta}
        <h2 className="text-center">{t("title")}</h2>
        <div className="flex flex-col items-center gap-12 sm:gap-24 w-full max-w-xs mt-12 sm:mt-16 [&_form>button]:w-full">
            <AvatarSection user={user} updateUser={updateUser}/>
            <ProfileSection user={user} updateUser={updateUser}/>
            <HistoryVisibilitySection user={user} updateUser={updateUser}/>
            <PlaybackSection user={user} updateUser={updateUser}/>
            <LetterboxdSection user={user}/>
            <PasswordSection/>
            <AccountSection/>
        </div>
    </div>);
}

function ProfileSection({user, updateUser}: {user: iUser, updateUser?: (patch: Partial<iUser>) => void}) {
    const {addNotification} = useNotification();
    const t = useTranslations("profile.fields");
    const tSuccess = useTranslations("notifications.success");

    const handleUpdateUser = (data: iToken | iUser) => {
        if ("username" in data) {
            if (updateUser)
                updateUser(data);
            addNotification(tSuccess("infoChanged"), "success");
        }
    };

    return (<div className="flex flex-col gap-8 w-full">
        <Form formType="update" request={patchUser} handleRequest={handleUpdateUser} t={t} extraParam={user.id}
              fields={["username"]} currentValues={[user.username]}/>
    </div>);
}

function HistoryVisibilitySection({user, updateUser}: {user: iUser, updateUser?: (patch: Partial<iUser>) => void}) {
    const t = useTranslations("settings");
    const {execute} = useApiMutation();
    const queryClient = useQueryClient();
    const current = user.history_visibility ?? "public";

    const changeVisibility = async (visibility: tHistoryVisibility) => {
        if (visibility === current)
            return;
        const data = await execute((locale) => patchUser(locale, ["history_visibility", visibility], user.id));
        if (data && updateUser)
            updateUser({history_visibility: visibility});
    };

    const changeOwnActivity = async (show: boolean) => {
        const data = await execute((locale) => updateOwnActivity(locale, user.id, show));
        if (!data)
            return;
        updateUser?.({show_own_activity: show});
        void queryClient.invalidateQueries({queryKey: ["user-media-history", "following"]});
        MEDIA_TYPES.forEach((type) => void queryClient.invalidateQueries({queryKey: ["medias", type, SEARCH_FRIENDS]}));
    };

    return (<div className="flex flex-col gap-3 items-center w-full">
        <p className="uppercase font-bold">{t("historyVisibility")}</p>
        <div className="flex gap-2 justify-center">
            {HISTORY_VISIBILITIES.map((visibility) =>
                <RadioButton key={visibility} selected={current === visibility} onClick={() => void changeVisibility(visibility)}>
                    {t(`visibility.${visibility}`)}
                </RadioButton>)}
        </div>
        <SmallText className="text-[0.6875rem]! sm:text-xs!">{t(`visibilityDescription.${current}`)}</SmallText>
        <IconToggle val={!!user.show_own_activity} setter={(show) => void changeOwnActivity(show)} icon={<EyeIcon size={18} color="current"/>} className="mt-1 text-xs! sm:text-sm!">
            <span className="custom-caps-trim -translate-y-px">{t("showOwnActivity")}</span>
        </IconToggle>
    </div>);
}

function PlaybackSection({user, updateUser}: {user: iUser, updateUser?: (patch: Partial<iUser>) => void}) {
    const t = useTranslations("settings");
    const {execute} = useApiMutation();

    const changePreload = async (preload: boolean) => {
        if (await execute((locale) => updatePreloadVideos(locale, user.id, preload)))
            updateUser?.({preload_videos: preload});
    };

    return (<div className="flex flex-col gap-3 items-center w-full">
        <p className="uppercase font-bold">{t("playback")}</p>
        <IconToggle val={user.preload_videos !== false} setter={(preload) => void changePreload(preload)} icon={<DownloadIcon size={18} color="current"/>} className="text-xs! sm:text-sm!">
            <span className="custom-caps-trim -translate-y-px">{t("preloadVideos")}</span>
        </IconToggle>
        <SmallText className="text-[0.6875rem]! sm:text-xs!">{t(user.preload_videos !== false ? "preloadVideosOn" : "preloadVideosOff")}</SmallText>
    </div>);
}

function AvatarSection({user, updateUser}: {user: iUser, updateUser?: (patch: Partial<iUser>) => void}) {
    const colors = ["yellow", "pink", "green", "purple", "blue", "red"];
    const t = useTranslations("profile");
    const tError = useTranslations("notifications.error");
    const {addNotification} = useNotification();
    const {execute} = useApiMutation();
    const fileRef = useRef<HTMLInputElement>(null);

    const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];

        e.target.value = "";
        if (!file)
            return;
        if (!PICTURE_TYPES.includes(file.type))
            return addNotification(tError("pictureInvalid"), "error");
        if (file.size > PICTURE_MAX_SIZE_MB * 1024 * 1024)
            return addNotification(tError("pictureTooLarge", {max: PICTURE_MAX_SIZE_MB}), "error");
        const data = await execute((locale) => uploadProfilePicture(locale, user.id, file));
        if (data && updateUser)
            updateUser({profile_picture: data.profile_picture});
    };

    const handleNewAvatar = (newData: string[]) => {
        const makePostRequest = async () => {
            return await execute((locale) => patchUser(locale, newData, user.id));
        };

        makePostRequest().then((data) => {
            if (data) {
                const newPartialUser: Record<string, string> = {};
                newPartialUser[newData[0]] = newData[1];
                if (updateUser)
                    updateUser(newPartialUser);
            }
        })
    }

    return (<div className="flex flex-col gap-2 items-center w-full">
        <ProfilePicture user={user} size={2} className="mb-2" />
        <input ref={fileRef} type="file" accept={PICTURE_TYPES.join(",")} className="hidden" onChange={(e) => void handleUpload(e)}/>
        <TextButton className="hover:text-accent" onClick={() => fileRef.current?.click()}>{t("uploadPicture")}</TextButton>
        {user.profile_picture && <TextButton className="text-red hover:text-red-hover"
            onClick={() => handleNewAvatar(["profile_picture", ""])}>{t("remove")}</TextButton>}

        <div className="flex justify-between gap-2 mt-4 mx-auto">
            {colors.map((color, index) => (
                <button key={index} onClick={() => handleNewAvatar(["color", color])}>
                    <ProfilePicture user={{...user, profile_picture: null}} color={color} className={user.color === color ? "border-3" : ""}/>
                </button>
            ))}
        </div>
    </div>);
}

function PasswordSection() {
    const {addNotification} = useNotification();
    const t = useTranslations("auth.changePassword");
    const tSuccess = useTranslations("notifications.success");

    const handlePasswordChange = () => {
        addNotification(tSuccess("passwordChanged"), "success");
    };

    return (<div className="w-full">
        <Form formType="auth" request={postNewPassword} handleRequest={handlePasswordChange} t={t}
              fields={["current-password", "new-password", "confirm-new-password"]} />
    </div>);
}

function AccountSection() {
    const tProfile = useTranslations("profile");
    const {user, logout} = useAuth();
    const {openModal} = useModal();
    const {addNotification} = useNotification();
    const {execute} = useApiMutation();
    const tSuccess = useTranslations("notifications.success");
    const locale = useLocale();

    const handleCloseSessions = async () => {
        if (await execute(closeOtherSessions))
            addNotification(tSuccess("sessionsClosed"), "success");
    };

    const handleDeleteAccount = () => {
        if (!user)
            return;
        openModal({type: "delete-confirmation", deleteObjId: user.id, deleteMessage: tProfile("deleteAccountWarning"), deleteFunc: async () => {
            await deleteUser(locale, user.id);
            logout();
        }});
    };

    return (<div className="flex flex-col items-center gap-6 w-full">
        <button className="text-xs text-gray hover:text-dblack cursor-pointer" onClick={() => openModal({type: "blocked"})}>
            {tProfile("seeBlocked")}
        </button>
        <TextButton className="hover:text-accent" onClick={() => void handleCloseSessions()}>{tProfile("closeSessions")}</TextButton>
        <TextButton className="text-red hover:text-red-hover" onClick={handleDeleteAccount}>{tProfile("deleteAccount")}</TextButton>
    </div>);
}
