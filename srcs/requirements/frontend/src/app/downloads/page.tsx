"use client";

import {useTranslations} from "next-intl";
import AdminPage from "@/components/admin/AdminPage";
import AdminDownloads from "@/components/admin/AdminDownloads";

export default function Page() {
    const t = useTranslations("nav");

    return (<AdminPage title={t("downloads")}><AdminDownloads/></AdminPage>);
}
