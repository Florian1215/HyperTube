"use client";

import {useTranslations} from "next-intl";
import AdminPage from "@/components/admin/AdminPage";
import AdminRequests from "@/components/admin/AdminRequests";

export default function Page() {
    const t = useTranslations("nav");

    return (<AdminPage title={t("requests")}><AdminRequests/></AdminPage>);
}
