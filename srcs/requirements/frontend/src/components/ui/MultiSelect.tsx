import React, {useEffect, useRef, useState} from "react";
import {CheckIcon, RightIcon} from "@/components/Icons";
import {menuExit} from "@/utils/exitAnimation";

const MENU_WIDTH = 256;

/** Looks like a FilterSelect. A click on a name chooses this option only. Its circle, or Ctrl with the click, adds or removes it: there is
 * always at least one. */
export default function MultiSelect<T extends string>({label, text, options, values, onChange}: {label: string, text: string, options: {value: T, label: string, disabled?: boolean}[], values: T[], onChange: (values: T[]) => void}) {
    const [isOpen, setIsOpen] = useState(false);
    const [alignRight, setAlignRight] = useState(false);
    const container = useRef<HTMLDivElement>(null);
    const button = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!isOpen)
            return;
        const closeOutside = (e: PointerEvent) => {
            if (!container.current?.contains(e.target as Node))
                setIsOpen(false);
        };
        menu.current?.querySelector<HTMLElement>("[data-checked=true]")?.focus({preventScroll: true});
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

    // up and down between the options, left and right between the circle and the name
    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "Escape")
            return close();
        const focused = document.activeElement as HTMLElement;
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            focused.parentElement?.querySelector<HTMLElement>(`[data-column=${e.key === "ArrowLeft" ? "check" : "name"}]`)?.focus();
            return;
        }
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp")
            return;
        e.preventDefault();
        const items = [...menu.current?.querySelectorAll<HTMLElement>(`[data-column=${focused.dataset.column ?? "name"}]:enabled`) ?? []];
        const index = items.indexOf(focused) + (e.key === "ArrowDown" ? 1 : -1);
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
                {options.map((option) => {
                    const checked = values.includes(option.value);

                    return (<div key={option.value} className={`flex items-stretch rounded-media ${option.disabled ? "opacity-40 pointer-events-none" : "hover:bg-dwhite-light"}`}>
                        <OptionButton role="menuitemcheckbox" aria-label={option.label} aria-checked={checked} disabled={option.disabled} data-column="check"
                            className="group flex shrink-0 items-center pl-3 pr-2 py-2.5" toggleAction={() => toggle(option.value)} clickAction={() => toggle(option.value)}>
                            <span className={`flex size-5 items-center justify-center rounded-full border border-dblack ${checked ? "bg-dblack" : "group-hover:bg-dblack/15"}`}>
                                {checked && <CheckIcon color="dwhite" size={10} className="*:stroke-2"/>}
                            </span>
                        </OptionButton>
                        <OptionButton role="menuitem" disabled={option.disabled} data-column="name" data-checked={checked}
                            className={`flex-1 min-w-0 truncate pl-1 pr-3 py-2.5 text-left text-sm ${checked ? "font-medium" : ""}`} toggleAction={() => toggle(option.value)} clickAction={() => {
                                onChange([option.value]);
                                close();
                            }}>{option.label}</OptionButton>
                    </div>);
                })}
            </div>
        </div>}
    </div>);
}

/** A button with another action when Ctrl is pressed. */
function OptionButton({toggleAction, clickAction, ...props}: {toggleAction: () => void, clickAction: () => void, "data-column": string, "data-checked"?: boolean} & React.ComponentProps<"button">) {
    return (<button {...props} type="button"
        onPointerDown={(e) => {
            // on a Mac, a click with Ctrl is a right click: there is no click event after it
            if (e.ctrlKey && (e.button === 0 || e.button === 2))
                toggleAction();
        }}
        onKeyDown={(e) => {
            if (!e.ctrlKey || (e.key !== "Enter" && e.key !== " "))
                return;
            e.preventDefault();
            if (!e.repeat)
                toggleAction();
        }}
        onClick={(e) => {
            // already done when the key or the button was pressed
            if (!e.ctrlKey)
                clickAction();
        }}/>);
}
