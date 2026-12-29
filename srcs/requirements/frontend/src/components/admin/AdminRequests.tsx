import React, {useRef, useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import {useQueryClient} from "@tanstack/react-query";
import {uploadRequestTorrent, useAdminRequests} from "@/services/admin.service";
import useNotification from "@/contexts/NotificationContext";
import useApiMutation from "@/hooks/useApiMutation";
import {iAdminDownload, iAdminRequest} from "@/types/admin";
import computeTotalPage from "@/utils/computeTotalPage";
import Pagination from "@/components/ui/Pagination";
import SmallText from "@/components/ui/SmallText";
import Button from "@/components/ui/Button/Button";
import {AdminCell, AdminRow, AdminTable, formatDateTime, MediaThumbnail, UserCell} from "@/components/admin/AdminTable";
import AdminImports from "@/components/admin/AdminImports";
import RequesterPicker from "@/components/admin/RequesterPicker";

export default function AdminRequests() {
    const [selected, setSelected] = useState<iAdminDownload>();
    const [importsIndex, setImportsIndex] = useState(1);

    const openImported = (download: iAdminDownload) => {
        setImportsIndex(1);
        setSelected(download);
    };

    return (<div className="flex flex-col gap-12">
        <RequestsList importedAction={openImported}/>
        <AdminImports index={importsIndex} setIndexAction={setImportsIndex} selected={selected} selectAction={setSelected}/>
    </div>);
}

function RequestsList({importedAction}: {importedAction: (download: iAdminDownload) => void}) {
    const [index, setIndex] = useState(1);
    const t = useTranslations("adminPanel");
    const {data: requests} = useAdminRequests(index);
    const lastPage = requests ? Math.max(1, Math.ceil(requests.count / requests.per_page)) : index;

    if (index > lastPage)
        setIndex(lastPage);

    if (requests && requests.count === 0)
        return (<SmallText>{t("noRequests")}</SmallText>);
    return (<Pagination currentIndex={index} onClick={setIndex} totalPage={computeTotalPage(requests)} variableMT={true}>
        <AdminTable loading={!requests} headers={["", t("media"), t("requestedBy"), t("requestedAt"), ""]}>
            {requests?.results.map((request) => <RequestRow key={request.id} request={request} importedAction={importedAction}/>)}
        </AdminTable>
    </Pagination>);
}

function RequestRow({request, importedAction}: {request: iAdminRequest, importedAction: (download: iAdminDownload) => void}) {
    const t = useTranslations("adminPanel");
    const locale = useLocale();
    const tSuccess = useTranslations("notifications.success");
    const queryClient = useQueryClient();
    const {addNotification} = useNotification();
    const {execute} = useApiMutation();
    const fileInput = useRef<HTMLInputElement>(null);
    const [uploading, setUploading] = useState(false);
    const {media} = request;
    const season = request.season_number !== null ? t("season", {number: request.season_number}) : undefined;
    const href = `/${media.type}/${media.id}` + (season ? `?season=${request.season_number}&episode=1` : "");

    const handleUpload = async (file: File) => {
        setUploading(true);
        const uploaded = await execute(() => uploadRequestTorrent(locale, request.id, file));
        setUploading(false);
        if (!uploaded)
            return;
        addNotification(tSuccess("torrentImported", {title: [media.title, season].filter(Boolean).join(" ")}), "success");
        importedAction(uploaded);
        ["admin-requests", "admin-downloads", "torrents", "torrent-request"].forEach((key) => void queryClient.invalidateQueries({queryKey: [key]}));
    };

    return (<AdminRow>
        <AdminCell className="w-0 py-3 align-top!"><MediaThumbnail media={media} href={href}/></AdminCell>
        <AdminCell className="max-w-80">
            <p className="font-semibold uppercase truncate">{media.title}{season && <span className="font-light ml-2">{season}</span>}</p>
            <p className="text-xs text-gray">{media.year}</p>
        </AdminCell>
        <AdminCell>
            <div className="flex flex-col gap-1">{request.users.map((user) => <div key={user.id} className="flex items-center gap-2">
                <UserCell user={user}/>
                {user.is_admin && <RequesterPicker request={request} user={user}/>}
            </div>)}</div>
        </AdminCell>
        <AdminCell className="whitespace-nowrap">{formatDateTime(request.created_at, locale)}</AdminCell>
        <AdminCell className="w-0">
            <input ref={fileInput} type="file" accept=".torrent,application/x-bittorrent" className="hidden" onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file)
                    void handleUpload(file);
            }}/>
            <Button disabled={uploading} onClick={() => fileInput.current?.click()}>{t(uploading ? "uploadingTorrent" : "uploadTorrent")}</Button>
        </AdminCell>
    </AdminRow>);
}
