"use client";

import React, {useEffect} from "react";
import {iToken, iUser} from "@/types/user";
import {useRouter} from "@/i18n/navigation";
import {useTranslations} from "next-intl";
import useModal from "@/contexts/ModalContext";
import useNotification from "@/contexts/NotificationContext";
import useAuth from "@/contexts/AuthContext";
import ModalLayout from "@/components/layout/ModalLayout";
import Form from "@/components/ui/Form";
import {postLogin, postRegister} from "@/services/auth.service";
import TextButton from "@/components/ui/Button/TextButton";

type AuthModalType = "signin" | "register";

export default function AuthModalLayout({type}: {type: AuthModalType}) {
    const t = useTranslations(`auth.${type}`);
    const {activeModal, openModal, closeModal} = useModal();
    const isReg = type === "register";
    const otherType: AuthModalType = isReg ? "signin" : "register";
    const {addNotification} = useNotification();
    const router = useRouter();
    const {user, login, callbackUrl, setCallbackUrl} = useAuth();
    const tSuccess = useTranslations("notifications.success");
    const tError = useTranslations("notifications.error");

    const open = activeModal.type === type;

    // the session came back in the meantime, when the API was only down for a moment
    useEffect(() => {
        if (open && user)
            closeModal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, user]);

    if (!open)
        return null;

    const handleLoginRegister = async (data: iToken | iUser) => {
        if ("access" in data) {
            try {
                await login(data.access, data.refresh);
            } catch {
                addNotification(tError("network"), "error");
                return;
            }
            closeModal();
            if (callbackUrl) {
                router.push(callbackUrl);
                setCallbackUrl(undefined);
            }
            addNotification(tSuccess(isReg ? "accountCreatedSuccess" : "login"), "success");
            if (activeModal.reload)
                activeModal.reload();
        }
    };

    return (<ModalLayout onCloseAction={activeModal.noClose === undefined ? () => {
        if (activeModal.noClose === undefined) {
            setCallbackUrl(undefined);
            closeModal();
        }
    } : undefined} title={t(`title${callbackUrl ? "LoginRequired" : ""}`)}>
        <Form formType={type} request={isReg ? postRegister : postLogin} handleRequest={handleLoginRegister} t={t}
              fields={["username", "password"]} />
        <div className="flex gap-2 mt-2">
            <span className="text-sm">{t(isReg ? "haveAccount" : "noAccount")}</span>
            <TextButton className="hover:text-accent" onClick={() => {closeModal(); openModal({type: otherType, noClose: activeModal.noClose});}}>{t(otherType)}</TextButton>
        </div>
    </ModalLayout>);
}
