import React, {useEffect, useRef, useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import {useQueryClient} from "@tanstack/react-query";
import {useDebounce} from "use-debounce";
import {updateRequestUser, useAdminUsers} from "@/services/admin.service";
import useApiMutation from "@/hooks/useApiMutation";
import {iAdminRequest} from "@/types/admin";
import {iUser} from "@/types/user";
import {iAxe} from "@/types/utils";
import {RightIcon} from "@/components/Icons";
import {MenuAction} from "@/components/MediaRightClick";
import IconButton from "@/components/ui/Button/IconButton";
import ProfilePicture from "@/components/ProfilePicture";

const MENU_WIDTH = 256;
const MENU_HEIGHT = 320;

/** The arrow next to an admin who requested a media: gives the request to the user it was made for. */
export default function RequesterPicker({request, user}: {request: iAdminRequest, user: iUser}) {
    const t = useTranslations("adminPanel");
    const [position, setPosition] = useState<iAxe>();
    const container = useRef<HTMLDivElement>(null);

    const toggle = () => {
        const rect = container.current?.getBoundingClientRect();
        if (position || !rect)
            return setPosition(undefined);
        // the table scrolls and would cut the menu: placed on the screen instead, entirely visible
        setPosition({
            x: Math.max(8, Math.min(rect.left, window.innerWidth - MENU_WIDTH - 8)),
            y: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - MENU_HEIGHT - 8)),
        });
    };

    return (<div ref={container} className="flex">
        <IconButton title={t("changeRequester")} className="p-1.5" onClick={toggle}>
            <span className={`block transition-transform ${position ? "-rotate-90" : "rotate-90"}`}><RightIcon color="current" size={11}/></span>
        </IconButton>
        {position && <UserMenu request={request} user={user} position={position} container={container} close={() => setPosition(undefined)}/>}
    </div>);
}

function UserMenu({request, user, position, container, close}: {request: iAdminRequest, user: iUser, position: iAxe, container: React.RefObject<HTMLDivElement | null>, close: () => void}) {
    const tSearch = useTranslations("search");
    const locale = useLocale();
    const queryClient = useQueryClient();
    const {execute} = useApiMutation();
    const [search, setSearch] = useState("");
    const [debouncedSearch] = useDebounce(search.trim(), 200);
    const {data: users} = useAdminUsers(1, true, debouncedSearch);
    const [saving, setSaving] = useState(false);
    const others = users?.results.filter((u) => u.is_active && u.id !== user.id);

    useEffect(() => {
        const closeOutside = (e: Event) => {
            if (!(e.target instanceof Node && container.current?.contains(e.target)))
                close();
        };
        const closeOnEscape = (e: KeyboardEvent) => {
            if (e.key === "Escape")
                close();
        };

        document.addEventListener("pointerdown", closeOutside);
        document.addEventListener("keydown", closeOnEscape);
        // the menu doesn't follow the page, but its own list can scroll
        window.addEventListener("scroll", closeOutside, true);
        return () => {
            document.removeEventListener("pointerdown", closeOutside);
            document.removeEventListener("keydown", closeOnEscape);
            window.removeEventListener("scroll", closeOutside, true);
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const chooseUser = async (newUser: iUser) => {
        if (saving)
            return;
        setSaving(true);
        // null after an error, like the empty answer of the API
        const saved = await execute(async () => {
            await updateRequestUser(locale, request.id, user.id, newUser.id);
            return true;
        });
        setSaving(false);
        if (!saved)
            return;
        ["admin-requests", "torrent-request"].forEach((key) => void queryClient.invalidateQueries({queryKey: [key]}));
        close();
    };

    return (<div className="fixed z-50 flex flex-col custom-shadow-m bg-dwhite p-1 border rounded-media" style={{left: position.x, top: position.y, width: MENU_WIDTH, maxHeight: MENU_HEIGHT}}>
        <input type="search" autoFocus={true} value={search} onChange={(e) => setSearch(e.target.value)} aria-label={tSearch("usersSearchPlaceholder")}
               placeholder={tSearch("usersSearchPlaceholder")} className="shrink-0 w-full px-3 py-2 text-sm border-b"/>
        <div className="overflow-y-auto pt-1">
            {others?.map((u) => <MenuAction key={u.id} onClick={() => void chooseUser(u)}>
                <ProfilePicture user={u} size={3}/>
                <span className="font-semibold truncate">{u.username}</span>
            </MenuAction>)}
            {others?.length === 0 && <p className="px-3 py-2 text-sm text-gray">{tSearch("noUsers")}</p>}
        </div>
    </div>);
}
