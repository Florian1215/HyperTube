import {ReactNode} from "react";
import {RightIcon} from "@/components/Icons";

/** A select that looks like the radio buttons: filled when its value is not the default one. */
export default function FilterSelect({label, value, onChange, active, children}: {label: string, value: string, onChange: (value: string) => void, active: boolean, children: ReactNode}) {
    return (<div className={`relative flex items-center rounded-media border border-black-light ${active ? "text-dwhite bg-dblack" : "text-dblack bg-dwhite hover:bg-dwhite-light"}`}>
        <select aria-label={label} title={label} value={value} onChange={(e) => onChange(e.target.value)}
                className="appearance-none field-sizing-content cursor-pointer rounded-media bg-inherit uppercase pl-2 sm:pl-4 pr-6 sm:pr-9 py-1 sm:py-2 text-xs sm:text-sm">
            {children}
        </select>
        <span className="absolute right-2 sm:right-3.5 rotate-90 pointer-events-none"><RightIcon color="current" size={10}/></span>
    </div>);
}
