import React, {useEffect} from "react";
import {useTranslations} from "next-intl";
import {usePathname, useRouter} from "@/i18n/navigation";
import useModal from "@/contexts/ModalContext";
import useNotification from "@/contexts/NotificationContext";
import useAuth from "@/contexts/AuthContext";
import SmallText from "@/components/ui/SmallText";
import TextButton from "@/components/ui/Button/TextButton";
import {ApiError} from "@/services/apiClient";

/** An error of a refresh in the background doesn't replace what is already displayed, unless it can't be seen anymore. */
export function isPageError(error: Error | null, data: unknown): error is Error {
    return !!error && (data === undefined || error instanceof ApiError && [401, 403, 404].includes(error.status));
}

/** Replaces a page whose content can't be loaded. Only a content that doesn't exist sends back to the home page:
 * the other errors can be temporary, the page stays there and can be loaded again. */
export default function LoadError({error, translation, retryAction}: {error: Error, translation: "Film" | "Serie" | "User" | "People", retryAction: () => void}) {
    const {openModal} = useModal();
    const {addNotification} = useNotification();
    const {setCallbackUrl, logout} = useAuth();
    const tError = useTranslations("notifications.error");
    const pathname = usePathname();
    const router = useRouter();
    const status = error instanceof ApiError ? error.status : undefined;

    useEffect(() => {
        if (status === 401) {
            setCallbackUrl(pathname);
            openModal({type: "signin"});
            logout();
        } else if (status === 404) {
            addNotification(tError("notFound" + translation), "error");
            router.push("/");
        }
    // once by error, not each time a context changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [error]);

    if (status === 401)
        return (<button className="w-full" onClick={() => openModal({type: "signin"})}>
            <SmallText className="hover:text-accent">{tError("loginRequired")}</SmallText>
        </button>);
    if (status === 404)
        return (<SmallText>{tError("notFound" + translation)}</SmallText>);
    return (<RetryError error={error} retryAction={retryAction}/>);
}

/** An error that can be temporary, with a button to load the content again. */
export function RetryError({error, retryAction}: {error: Error, retryAction: () => void}) {
    const tError = useTranslations("notifications.error");

    return (<div role="alert" className="flex flex-col items-center gap-2 px-4 py-10">
        <SmallText>{tError(error instanceof ApiError ? "unknown" : "network")}</SmallText>
        <TextButton className="hover:text-accent" onClick={retryAction}>{tError("retry")}</TextButton>
    </div>);
}
