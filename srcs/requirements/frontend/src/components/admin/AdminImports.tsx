import React, {useEffect} from "react";
import {useLocale, useTranslations} from "next-intl";
import {useAdminImports} from "@/services/admin.service";
import {iAdminDownload} from "@/types/admin";
import computeTotalPage from "@/utils/computeTotalPage";
import Pagination from "@/components/ui/Pagination";
import Button from "@/components/ui/Button/Button";
import DownloadStatus from "@/components/admin/DownloadStatus";
import SubtitlesModal from "@/components/admin/SubtitlesModal";
import {AdminCell, AdminRow, AdminTable, episodeCode, formatDateTime, MediaThumbnail} from "@/components/admin/AdminTable";

/** The movies and episodes imported by the admins, listed until they are deleted; the subtitles of the selected one are edited in a modal. */
export default function AdminImports({index, setIndexAction, selected, selectAction}: {index: number, setIndexAction: (index: number) => void, selected?: iAdminDownload, selectAction: (download?: iAdminDownload) => void}) {
    const t = useTranslations("adminPanel");
    const locale = useLocale();
    const {data: imports} = useAdminImports(index);
    const lastPage = imports ? Math.max(1, Math.ceil(imports.count / imports.per_page)) : index;
    // its status is the one of the list, once it's in it
    const download = selected && (imports?.results.find(({id}) => id === selected.id) ?? selected);
    const modal = download && <SubtitlesModal key={download.id} download={download} closeAction={() => selectAction(undefined)}/>;

    // some of them were deleted meanwhile
    useEffect(() => {
        if (index > lastPage)
            setIndexAction(lastPage);
    }, [index, lastPage, setIndexAction]);

    if (!imports?.count)
        return modal;
    return (<section className="flex flex-col gap-6">
        <h3>{t("imports")}</h3>
        {modal}
        <Pagination currentIndex={index} onClick={setIndexAction} totalPage={computeTotalPage(imports)} variableMT={true}>
            <AdminTable loading={false} headers={["", t("media"), t("requestedAt"), t("status"), ""]}>
                {imports.results.map((item) => {
                    const episode = episodeCode(item.season_number, item.episode_number);
                    const {media} = item;
                    const href = `/${media.type}/${media.id}` + (episode ? `?season=${item.season_number}&episode=${item.episode_number}` : "");

                    return (<AdminRow key={item.id}>
                        <AdminCell className="w-0 py-3 align-top!"><MediaThumbnail media={media} href={href}/></AdminCell>
                        <AdminCell className="max-w-80">
                            <p className="font-semibold uppercase truncate">{media.title}{episode && <span className="font-light ml-2">{episode}</span>}</p>
                            <p className="text-xs text-gray truncate" title={item.torrent_title}>{item.torrent_title}</p>
                        </AdminCell>
                        <AdminCell className="whitespace-nowrap">{formatDateTime(item.created_at, locale)}</AdminCell>
                        <AdminCell className="max-w-64"><DownloadStatus download={item}/></AdminCell>
                        <AdminCell className="w-0">
                            <Button onClick={() => selectAction(item)}>{t("subtitles")}</Button>
                        </AdminCell>
                    </AdminRow>);
                })}
            </AdminTable>
        </Pagination>
    </section>);
}
