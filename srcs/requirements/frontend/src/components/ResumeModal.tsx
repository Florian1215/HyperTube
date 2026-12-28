"use client";

import React, {useLayoutEffect} from "react";
import {useTranslations} from "next-intl";
import ModalLayout from "@/components/layout/ModalLayout";
import Button from "@/components/ui/Button/Button";
import {tMedia, tResumeChoice} from "@/types/utils";
import formatTime from "@/utils/formatTime";
import lockScroll from "@/utils/lockScroll";

/** Asked when the position to resume isn't downloaded yet: the download goes on behind it. */
export default function ResumeModal({time, type, chooseAction, closeAction}: {time: number, type: tMedia, chooseAction: (choice: tResumeChoice) => void, closeAction: () => void}) {
    const t = useTranslations("media.resumeChoice");

    useLayoutEffect(() => lockScroll(), []);

    return (<ModalLayout title={t("title")} onCloseAction={closeAction}>
        <div className="flex flex-col gap-3 max-w-120 mb-6">
            <p className="font-medium">{t("question")}</p>
            <p className="text-sm text-gray">{t("explanation", {time: formatTime(time), type})}</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full">
            <Button className="w-full" onClick={() => chooseAction("wait")}>{t("wait")}</Button>
            <Button variant="secondary" className="w-full border" onClick={() => chooseAction("start")}>{t("start")}</Button>
        </div>
    </ModalLayout>);
}
