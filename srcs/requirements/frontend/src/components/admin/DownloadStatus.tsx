import React from "react";
import {useTranslations} from "next-intl";
import {iAdminDownload, tDownloadStatus} from "@/types/admin";

const STATUS_CLASSNAMES: Record<tDownloadStatus, string> = {
    "not-downloaded": "bg-dwhite-light text-dblack",
    downloading: "bg-blue text-black",
    transcoding: "bg-yellow text-black",
    completed: "bg-green text-black",
    error: "bg-red text-black",
};

/** The status of a download, with its progress or its error. */
export default function DownloadStatus({download}: {download: iAdminDownload}) {
    const t = useTranslations("adminPanel");

    return (<>
        <span className={`inline-block rounded-media px-2 py-0.5 text-xs uppercase font-semibold whitespace-nowrap ${STATUS_CLASSNAMES[download.status]}`}>
            {t(`statuses.${download.status}`)}{download.status === "downloading" || (download.status === "transcoding" && download.progress < 100) ? ` ${Math.round(download.progress)}%` : ""}
        </span>
        {download.error && <p className="text-xs text-red mt-1 line-clamp-2 break-all" title={download.error}>{download.error}</p>}
    </>);
}
