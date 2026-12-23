import React, {useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import {useAdminImports} from "@/services/admin.service";
import computeTotalPage from "@/utils/computeTotalPage";
import Pagination from "@/components/ui/Pagination";
import Button from "@/components/ui/Button/Button";
import DownloadStatus from "@/components/admin/DownloadStatus";
import SubtitleEditor from "@/components/admin/SubtitleEditor";
import {AdminCell, AdminRow, AdminTable, episodeCode, formatDateTime, MediaThumbnail} from "@/components/admin/AdminTable";

/** The movies and episodes imported by the admins; the subtitles of the selected one are edited above the list. */
export default function AdminImports({selected, selectAction}: {selected?: string, selectAction: (downloadId?: string) => void}) {
    const [index, setIndex] = useState(1);
    const t = useTranslations("adminPanel");
    const locale = useLocale();
    const {data: imports} = useAdminImports(index);
    const lastPage = imports ? Math.max(1, Math.ceil(imports.count / imports.per_page)) : index;
    const download = imports?.results.find(({id}) => id === selected);

    // some of them were deleted meanwhile
    if (index > lastPage)
        setIndex(lastPage);

    if (!imports?.count)
        return null;
    return (<section className="flex flex-col gap-6">
        <h3>{t("imports")}</h3>
        {download && <SubtitleEditor key={download.id} download={download} closeAction={() => selectAction(undefined)}/>}
        <Pagination currentIndex={index} onClick={setIndex} totalPage={computeTotalPage(imports)} variableMT={true}>
            <AdminTable loading={false} headers={["", t("media"), t("requestedAt"), t("status"), ""]}>
                {imports.results.map((item) => {
                    const episode = episodeCode(item.season_number, item.episode_number);
                    const {media} = item;
                    const href = `/${media.type}/${media.id}` + (episode ? `?season=${item.season_number}&episode=${item.episode_number}` : "");

                    return (<AdminRow key={item.id}>
                        <AdminCell className="w-0"><MediaThumbnail media={media} href={href}/></AdminCell>
                        <AdminCell className="max-w-80">
                            <p className="font-semibold uppercase truncate">{media.title}{episode && <span className="font-light ml-2">{episode}</span>}</p>
                            <p className="text-xs text-gray truncate" title={item.torrent_title}>{item.torrent_title}</p>
                        </AdminCell>
                        <AdminCell className="whitespace-nowrap">{formatDateTime(item.created_at, locale)}</AdminCell>
                        <AdminCell className="max-w-64"><DownloadStatus download={item}/></AdminCell>
                        <AdminCell className="w-0">
                            <Button variant={item.id === selected ? "outline" : "primary"} onClick={() => selectAction(item.id === selected ? undefined : item.id)}>
                                {t(item.id === selected ? "closeSubtitles" : "subtitles")}
                            </Button>
                        </AdminCell>
                    </AdminRow>);
                })}
            </AdminTable>
        </Pagination>
    </section>);
}
