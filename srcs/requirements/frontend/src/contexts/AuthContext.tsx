"use client";

import {createContext, useContext, useEffect, useRef, useState, ReactNode} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {iUser} from "@/types/user";
import {usePathname, useRouter} from "@/i18n/navigation";
import {getUser} from "@/services/users.service";
import {postLogout} from "@/services/auth.service";
import {ApiError} from "@/services/apiClient";
import {useLocale} from "next-intl";
import {tLocale} from "@/i18n/routing";

interface AuthContextType {
    user?: iUser;
    loading?: boolean;
    login: (token: string, refresh: string) => Promise<void>;
    logout: () => void;
    updateUser: (patch: Partial<iUser>) => void;
    callbackUrl?: string
    setCallbackUrl: (callbackUrl?: string) => void;
}

/** How long (ms) before checking the session again when the API can't be reached. */
const RESTORE_RETRY_DELAY = 5000;

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({children}: {children: ReactNode}) {
    const [user, setUser] = useState<iUser>();
    const [callbackUrl, setCallbackUrl] = useState<string>();
    const router = useRouter();
    const pathname = usePathname();
    const locale = useLocale() as tLocale;
    const [loading, setLoading] = useState(true);
    const queryClient = useQueryClient();

    useEffect(() => {
        let timeout: ReturnType<typeof setTimeout> | undefined;
        let cancelled = false;

        const restoreSession = async () => {
            const access = localStorage.getItem("access");

            if (!access) {
                setLoading(false);
                return;
            }

            let data: iUser | undefined;
            try {
                data = await getUser(locale, 'me');
            } catch (error) {
                // the API can't be reached: the session may still be valid, it's checked again later.
                // Still loading: the pages that need an account would go back to the home page
                if (!(error instanceof ApiError && error.status < 500 && error.status !== 429)) {
                    if (!cancelled)
                        timeout = setTimeout(restoreSession, RESTORE_RETRY_DELAY);
                    return;
                }
            }
            // in development, the effect runs twice: the first answer is ignored, the loading isn't over
            if (cancelled)
                return;
            if (data)
                setUser(data);
            setLoading(false);
        };

        void restoreSession();
        return () => {
            cancelled = true;
            clearTimeout(timeout);
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // the medias hold the progress and the watchlist of the user: they are loaded again when the user changes.
    // An effect: the queries of the new user are already known, and those of the previous one disabled.
    const loadedFor = useRef<number | "nobody" | undefined>(undefined);
    useEffect(() => {
        if (loading)
            return;
        const current = user?.id ?? "nobody";
        if (loadedFor.current !== undefined && loadedFor.current !== current) {
            queryClient.removeQueries({type: "inactive"});
            void queryClient.invalidateQueries(undefined, {cancelRefetch: false});
        }
        loadedFor.current = current;
    }, [loading, user?.id, queryClient]);

    useEffect(() => {
        if (!user?.color)
            return;
        const root = document.documentElement;
        root.style.setProperty("--accent", `var(--color-${user.color})`);
        return () => {root.style.removeProperty("--accent");};
    }, [user?.color]);

    const login = async (access: string, refresh: string) => {
        localStorage.setItem("access", access);
        localStorage.setItem("refresh", refresh);
        try {
            setUser(await getUser(locale, 'me'));
        } catch (error) {
            localStorage.removeItem("access");
            localStorage.removeItem("refresh");
            throw error;
        }
    };

    const logout = () => {
        const refresh = localStorage.getItem("refresh");
        if (refresh)
            postLogout(refresh).catch(() => {});
        localStorage.removeItem("access");
        localStorage.removeItem("refresh");
        setUser(undefined);
        if (pathname === "/settings")
            router.push("/");
    };

    const updateUser = (patch: Partial<iUser>) => {
        setUser((prev) => {
            if (!prev)
                return prev;
            return {...prev, ...patch};
        });
    };

    return (<AuthContext.Provider
        value={{user, loading, login, logout, updateUser, callbackUrl, setCallbackUrl}}>
        {children}
    </AuthContext.Provider>);
}

export default function useAuth() {
    const context = useContext(AuthContext);
    if (!context)
        throw new Error("useAuth must be used inside AuthProvider");
    return context;
}
