import {iUser} from "@/types/user";

export type tPerm = "admin" | "medias.can_recommend_medias" | "torrents.can_set_default_torrent";

export default function hasPerm(user: iUser | undefined, perm: tPerm) {
    const perms = user?.perm ? user.perm.split(",") : [];
    return perms.includes("admin") || perms.includes(perm);
}
