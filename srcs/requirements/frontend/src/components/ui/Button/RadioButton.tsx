import {CURRENT_COLOR_HIGHLIGHT, useHoverEffect} from "@/components/ui/HoverEffect";

export default function RadioButton({children, selected, onClick, small = false}: {children: string, selected: boolean, onClick: () => void, small?: boolean}) {
    const hover = useHoverEffect({disabled: selected, shift: 6, scale: 1.05, highlightColor: CURRENT_COLOR_HIGHLIGHT});

    return (<button {...hover.handlers} {...hover.moveProps}
        className={`group/hover relative rounded-media ${hover.hoverClassName} ${hover.moveClassName} uppercase whitespace-nowrap ${small ? "px-2 py-1 text-xs" : "px-2 sm:px-4 py-1 sm:py-2 text-xs sm:text-sm"} border border-black-light ${selected ? "text-dwhite bg-dblack" : "text-dblack bg-dwhite hover:bg-dwhite-light"}`}
        onClick={onClick}>
        {children}
        {hover.highlight}
    </button>);
}
