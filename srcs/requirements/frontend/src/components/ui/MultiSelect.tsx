import React, {useEffect, useRef, useState} from "react";
import {CheckIcon, RightIcon} from "@/components/Icons";
import {menuExit} from "@/utils/exitAnimation";

const MENU_WIDTH = 256;

const isModified = (e: React.MouseEvent | React.KeyboardEvent) => e.ctrlKey || e.shiftKey || e.metaKey;

/** Looks like a FilterSelect. A click chooses one option, with Ctrl, Shift or Cmd it adds or removes it: there is always at least one.
 * Without a keyboard, on the touch screens, each tap adds or removes. */
export default function MultiSelect<T extends string>({label, text, hint, options, values, onChange}: {label: string, text: string, hint: string, options: {value: T, label: string, disabled?: boolean}[], values: T[], onChange: (values: T[]) => void}) {
    const [isOpen, setIsOpen] = useState(false);
    const [alignRight, setAlignRight] = useState(false);
    const container = useRef<HTMLDivElement>(null);
    const button = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    const isTouch = useRef(false);

    useEffect(() => {
        if (!isOpen)
            return;
        const closeOutside = (e: PointerEvent) => {
            if (!container.current?.contains(e.target as Node))
                setIsOpen(false);
        };
        menu.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus({preventScroll: true});
        document.addEventListener("pointerdown", closeOutside);
        return () => document.removeEventListener("pointerdown", closeOutside);
    }, [isOpen]);

    const close = () => {
        setIsOpen(false);
        button.current?.focus({preventScroll: true});
    };
    const toggle = (value: T) => {
        const newValues = options.map((option) => option.value).filter((option) => option === value ? !values.includes(value) : values.includes(option));
        if (newValues.length > 0)
            onChange(newValues);
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "Escape")
            return close();
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp")
            return;
        e.preventDefault();
        const items = [...menu.current?.querySelectorAll<HTMLElement>("button:enabled") ?? []];
        const index = items.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowDown" ? 1 : -1);
        items[(index + items.length) % items.length]?.focus();
    };

    return (<div ref={container} className="relative">
        <button ref={button} title={label} aria-label={`${label} : ${text}`} aria-haspopup="menu" aria-expanded={isOpen} onClick={(e) => {
            setAlignRight(e.currentTarget.getBoundingClientRect().left + MENU_WIDTH > document.documentElement.clientWidth);
            setIsOpen(!isOpen);
        }} className="flex items-center gap-2 sm:gap-3 cursor-pointer rounded-media border border-black-light text-dblack bg-dwhite hover:bg-dwhite-light uppercase pl-2 sm:pl-4 pr-2 sm:pr-3.5 py-1 sm:py-2 text-xs sm:text-sm">
            <span className="truncate max-w-48">{text}</span>
            <span className="rotate-90"><RightIcon color="current" size={10}/></span>
        </button>
        {isOpen && <div ref={menuExit} className={`animate-menu-in absolute z-50 top-full pt-1 ${alignRight ? "right-0 origin-top-right" : "left-0 origin-top-left"}`} style={{width: MENU_WIDTH}}>
            <div ref={menu} role="menu" aria-label={label} onKeyDown={handleKeyDown} onContextMenu={(e) => e.preventDefault()} className="custom-shadow-m rounded-media bg-dwhite p-1 border select-none">
                {options.map((option) => <button key={option.value} role="menuitemcheckbox" aria-checked={values.includes(option.value)} disabled={option.disabled}
                    className="flex items-center gap-2 w-full px-3 py-2 text-left text-sm rounded-media hover:bg-dwhite-light disabled:opacity-40 disabled:pointer-events-none"
                    onPointerDown={(e) => {
                        isTouch.current = e.pointerType !== "mouse";
                        // on a Mac, a click with Ctrl is a right click: there is no click event after it
                        if (!isTouch.current && isModified(e) && (e.button === 0 || (e.button === 2 && e.ctrlKey)))
                            toggle(option.value);
                    }}
                    onKeyDown={(e) => {
                        isTouch.current = false;
                        if (!isModified(e) || (e.key !== "Enter" && e.key !== " "))
                            return;
                        e.preventDefault();
                        if (!e.repeat)
                            toggle(option.value);
                    }}
                    onClick={(e) => {
                        // already done when the key or the button was pressed
                        if (isModified(e))
                            return;
                        if (isTouch.current)
                            return toggle(option.value);
                        onChange([option.value]);
                        close();
                    }}>
                    <span className="w-4 shrink-0">{values.includes(option.value) && <CheckIcon size={14}/>}</span>
                    <span className="truncate">{option.label}</span>
                </button>)}
                <p className="pointer-coarse:hidden px-3 pt-1 pb-2 text-xs text-gray">{hint}</p>
            </div>
        </div>}
    </div>);
}
