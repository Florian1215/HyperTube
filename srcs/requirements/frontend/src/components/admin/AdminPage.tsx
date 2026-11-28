"use client";

import React, {useEffect} from "react";
import {useRouter} from "@/i18n/navigation";
import useAuth from "@/contexts/AuthContext";
import hasPerm from "@/utils/hasPerm";
import PageMeta from "@/components/PageMeta";
import {PAGE_PX} from "@/utils/spacing";

/** A page reserved to the admins: the others are sent back to the home page. */
export default function AdminPage({title, children}: {title: string, children: React.ReactNode}) {
    const {user, loading} = useAuth();
    const router = useRouter();
    const isAdmin = hasPerm(user ?? undefined, "admin");

    useEffect(() => {
        if (!loading && !isAdmin)
            router.push("/");
    }, [loading, isAdmin, router]);

    return (<div className={`flex flex-col gap-6 sm:gap-12 ${PAGE_PX} mt-8 sm:mt-12 pb-16`}>
        <PageMeta title={title}/>
        <h2 className="text-center">{title}</h2>
        {isAdmin && children}
    </div>);
}
