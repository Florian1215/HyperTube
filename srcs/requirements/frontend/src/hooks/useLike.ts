import {useQueryClient} from "@tanstack/react-query";
import {useTranslations} from "next-intl";
import useNotification from "@/contexts/NotificationContext";
import {ApiError} from "@/services/apiClient";
import {syncMediaLike, updateMediaLike} from "@/services/medias.service";
import {iMedia} from "@/types/media";

export default function useLike() {
    const queryClient = useQueryClient();
    const {addNotification} = useNotification();
    const tError = useTranslations("notifications.error");

    return async (media: Pick<iMedia, "id" | "type" | "liked">) => {
        try {
            const res = await updateMediaLike(media.id, media.type, !media.liked);
            syncMediaLike(queryClient, media, res.liked);
        } catch (e) {
            addNotification(tError("failedChangeLike", {error: e instanceof ApiError ? e.message : String(e)}), "error");
        }
    };
}
