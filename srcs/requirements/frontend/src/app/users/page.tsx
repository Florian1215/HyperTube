"use client";

import {useTranslations} from "next-intl";
import AdminPage from "@/components/admin/AdminPage";
import AdminUsers from "@/components/admin/AdminUsers";

export default function Page() {
    const t = useTranslations("nav");

    return (<AdminPage title={t("users")}><AdminUsers/></AdminPage>);
}
