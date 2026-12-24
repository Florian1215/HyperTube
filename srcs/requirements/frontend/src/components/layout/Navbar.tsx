"use client";

import React, {useEffect, useRef, useState} from "react";
import {ExitDoorIcon, HypertubResponsiveLogo, SearchIcon, UpRightArrowIcon, UserIcon} from "@/components/Icons";
import {Link, usePathname, useRouter} from "@/i18n/navigation";
import {useSearchParams} from "next/navigation";
import {useTranslations} from "next-intl";
import ProfilePicture from "@/components/ProfilePicture";
import {useHoverEffect} from "@/components/ui/HoverEffect";
import useAuth from "@/contexts/AuthContext";
import useModal from "@/contexts/ModalContext";
import IconButton from "@/components/ui/Button/IconButton";
import Colors from "@/components/Colors";
import {PAGE_PX} from "@/utils/spacing";
import {menuExit} from "@/utils/exitAnimation";
import hasPerm from "@/utils/hasPerm";
import {useAdminImports, useAdminRequests} from "@/services/admin.service";

interface iMenuItem {
    name: string
    href?: string
    // opened in another tab, with an arrow at the end of its line
    external?: boolean
    // a line above it, to start a new group
    separated?: boolean
    action?: () => void
    danger?: boolean
    icon?: (selected: boolean) => React.ReactNode
}

export default function Navbar() {
    const {openModal, openSearch, closeSearch, searchOpen} = useModal();
    const {user, logout} = useAuth();
    const pathname = usePathname();
    const router = useRouter();
    const searchParams = useSearchParams();
    const t = useTranslations("nav");
    const searchType = pathname === "/search" ? searchParams.get("type") : undefined;
    const logoHover = useHoverEffect({shift: 6, scale: 1.03});

    const isAdmin = hasPerm(user ?? undefined, "admin");
    const {data: requests} = useAdminRequests(1, isAdmin);
    const {data: imports} = useAdminImports(1, isAdmin, false);
    const requestsCount = requests?.count ?? 0;

    const adminItems: iMenuItem[] = isAdmin ? [
        // the imported torrents stay in the page until they are deleted
        ...(requestsCount > 0 || imports?.count ? [{name: t("requests") + (requestsCount > 0 ? ` (${requestsCount})` : ""), href: "/requests"}] : []),
        {name: t("downloads"), href: "/downloads"},
        {name: t("users"), href: "/users"},
        {name: t("admin"), href: "/admin/", external: true},
    ] : [];
    const menuItems: iMenuItem[] = user ? [
        {name: t("profile"), href: `/users/${user.id}`},
        {name: t("settings"), href: "/settings"},
        {name: t("logout"), action: logout, danger: true, icon: (selected) => <ExitDoorIcon selected={selected} color="current"/>},
        ...adminItems.map((item, index) => ({...item, separated: index === 0})),
    ] : [
        {name: t("signin"), action: () => openModal({type: "signin"})},
        {name: t("createAccount"), action: () => openModal({type: "register"})},
    ];

    return (<>
    <nav className="flex justify-between items-center gap-3 px-6 sm:px-10 xl:px-16 py-4 sm:py-10">
        <Link {...logoHover.handlers} {...logoHover.moveProps} className={`group/hover ${logoHover.hoverClassName} ${logoHover.moveClassName} flex items-center text-dblack hover:text-accent`} href="/">
            <HypertubResponsiveLogo color="current"/>
        </Link>
        <NavLink href="/search" name={t("search")} selected={searchType === null || searchOpen} icon={<SearchIcon selected={searchType === null || searchOpen} color="current"/>} onClick={(e) => {
            if (pathname === "/search" || e.metaKey || e.ctrlKey || e.shiftKey)
                return;
            e.preventDefault();
            if (searchOpen)
                closeSearch();
            else
                openSearch();
        }}/>
        <NavLink href="/search?type=movies" name={t("movies")} selected={searchType === "movies"}/>
        <NavLink href="/search?type=series" name={t("series")} selected={searchType === "series"}/>
        <AccountMenu label={t("account")} items={menuItems} onClick={user ? () => router.push(`/users/${user.id}`) : () => openModal({type: "signin"})} hasMenu={!!user}>
            {(selected) => user ? <ProfilePicture user={user}/> : <UserIcon selected={selected}/>}
        </AccountMenu>
    </nav>
    <div className={`${PAGE_PX} mb-4 sm:mb-6`}>
        <Colors className="rounded-media overflow-hidden" heigth="h-1.5 sm:h-2.5 lg:h-3"/>
    </div>
    </>);
}

function NavLink({href, name, selected, icon, onClick}: {href: string, name: string, selected: boolean, icon?: React.ReactNode, onClick?: (e: React.MouseEvent) => void}) {
    return (<Link className="uppercase flex items-center hover:text-accent" href={href} title={name} onClick={onClick}>
        {icon}
        <span style={{transform: "translateY(-1px)"}} className={`text-lg xl:text-2xl whitespace-nowrap ${selected ? "font-base font-light" : "font-hairline"} ${icon ? "pl-1 xl:pl-2 hidden md:block" : ""}`}>{name}</span>
    </Link>);
}

const MENU_CLOSE_DELAY = 200;

function AccountMenu({label, items, onClick, hasMenu, children}: {label: string, items: iMenuItem[], onClick: () => void, hasMenu: boolean, children: (selected: boolean) => React.ReactNode}) {
    const [isOpen, setIsOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const pointerType = useRef<string | null>(null);
    const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const itemClassName = "uppercase text-xl font-hairline whitespace-nowrap";

    useEffect(() => {
        if (!isOpen)
            return;
        const closeMenu = (e: PointerEvent) => {
            if (!ref.current?.contains(e.target as Node))
                setIsOpen(false);
        };
        document.addEventListener("pointerdown", closeMenu);
        return () => document.removeEventListener("pointerdown", closeMenu);
    }, [isOpen]);

    useEffect(() => () => clearTimeout(closeTimer.current), []);

    return (<div ref={ref} className="relative flex items-center" onPointerEnter={(e) => {
        if (e.pointerType !== "mouse")
            return;
        clearTimeout(closeTimer.current);
        setIsOpen(true);
    }} onPointerLeave={(e) => {
        // a short delay, so the pointer can leave the menu for a moment without closing it
        if (e.pointerType === "mouse")
            closeTimer.current = setTimeout(() => setIsOpen(false), MENU_CLOSE_DELAY);
    }}>
        <button className="flex items-center" aria-label={label} aria-haspopup="menu" aria-expanded={isOpen} onPointerDown={(e) => {
            pointerType.current = e.pointerType;
        }} onClick={() => {
            const isMouse = pointerType.current === "mouse";
            pointerType.current = null;
            if (hasMenu && !isMouse)
                setIsOpen((open) => !open);
            else
                onClick();
        }}>
            {children(isOpen)}
        </button>
        {isOpen && <div ref={menuExit} className="animate-menu-in origin-top-right absolute z-50 top-full right-0 pt-2 sm:pt-4" role="menu">
            <div className="flex flex-col gap-1 items-start bg-dwhite py-4 px-5 custom-shadow-m border border-dblack rounded-media">
                {items.map((item) => <React.Fragment key={item.name}>
                    {item.separated && <hr className="self-stretch -mx-5 my-2 border-gray"/>}
                    {item.href && item.external ?
                        <a role="menuitem" className={`${itemClassName} flex items-center justify-between gap-4 w-full hover:text-accent`} href={item.href} target="_blank" rel="noopener noreferrer" onClick={() => setIsOpen(false)}>
                            {item.name}
                            <UpRightArrowIcon color="current"/>
                        </a> :
                        item.href ?
                        <Link role="menuitem" className={`${itemClassName} hover:text-accent`} href={item.href} onClick={() => setIsOpen(false)}>{item.name}</Link> :
                        <IconButton role="menuitem" className={`${itemClassName} flex items-center gap-2`} hoverColor={item.danger ? "red" : "accent"} onClick={() => {
                            setIsOpen(false);
                            item.action?.();
                        }}>
                            {item.icon && <>
                                <span className="group-hover:hidden">{item.icon(false)}</span>
                                <span className="hidden group-hover:block">{item.icon(true)}</span>
                            </>}
                            {item.name}
                        </IconButton>}
                </React.Fragment>)}
            </div>
        </div>}
    </div>);
}
