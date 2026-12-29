import React, {useEffect, useRef} from "react";
import HorizontalScroll from "@/components/ui/HorizontalScroll";
import smoothScrollTo from "@/utils/smoothScrollTo";

const CORNER_CLASSNAME = "absolute -top-px size-(--radius-media) border-t pointer-events-none";

const CURVE_MASK_CLASSNAME = "absolute h-px w-(--radius-media) bg-dwhite pointer-events-none";

function Side({position, active}: {position: "left" | "right", active: boolean}) {
    const left = position === "left";

    return (<div data-scroll-space className={`relative flex-1 min-w-6 sm:min-w-8 md:min-w-10 lg:min-w-12 pointer-events-none ${left ? "" : "-ml-px"}`}>
        {active && <span className={`${CURVE_MASK_CLASSNAME} bottom-0 ${left ? "right-0" : "left-0"}`}/>}
        <span className={`absolute inset-x-0 bottom-0 top-(--radius-media) border-b border-b-cblack ${left ? "border-r rounded-br-media" : "border-l rounded-bl-media"} ${active ? "border-cblack" : ""}`}/>
        {!active && <span className={`absolute bottom-0 h-px w-(--radius-media) bg-cblack ${left ? "right-0" : "left-0"}`}/>}
    </div>);
}

function centerTab(tab: HTMLElement | null) {
    const row = tab?.parentElement;
    if (!tab || !row)
        return;
    const tabRect = tab.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    smoothScrollTo(row, row.scrollLeft + tabRect.left - rowRect.left - (rowRect.width - tabRect.width) / 2, 300);
}

function SelectedEdge({position}: {position: "left" | "right"}) {
    const left = position === "left";
    const edge = left ? "-left-px" : "-right-px";

    return (<>
        <span className={`absolute -top-px h-px w-(--radius-media) bg-dblack pointer-events-none ${edge}`}/>
        <span className={`absolute inset-y-[calc(var(--radius-media)-1px)] w-px bg-cblack pointer-events-none ${edge}`}/>
        <span className={`${CURVE_MASK_CLASSNAME} -bottom-px ${left ? "right-full" : "left-full"}`}/>
        <span className={`absolute -bottom-px size-(--radius-media) border-b border-cblack pointer-events-none ${left ? "right-full border-r rounded-br-media" : "left-full border-l rounded-bl-media"}`}/>
    </>);
}

export default function Tabs({tabs, counts, activeTab, onChange}: {tabs: string[], counts?: (number | undefined)[], activeTab: number, onChange: (index: number) => void}) {
    const last = tabs.length - 1;
    const activeRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        const row = activeRef.current?.parentElement;
        if (!row)
            return;
        const observer = new ResizeObserver(() => centerTab(activeRef.current));
        observer.observe(row);
        Array.from(row.children).forEach((child) => observer.observe(child));
        return () => observer.disconnect();
    }, [activeTab, tabs.length]);

    return (<HorizontalScroll className="h-12 sm:h-16" borderB={true}>
        <Side position="left" active={activeTab === 0}/>
        {tabs.map((tab, index) => {
            const active = activeTab === index;
            const cornerColor = active ? "border-cblack" : "";
            const roundedLeft = index === 0 || active;
            const roundedRight = index === last || active;
            const leftEdge = roundedLeft ? "rounded-tl-media" : activeTab === index - 1 ? "rounded-bl-media" : undefined;
            const rightEdge = `${roundedRight ? "rounded-tr-media" : ""} ${activeTab === index + 1 ? "rounded-br-media" : ""}`.trim();
            const edges = `${leftEdge ? `-ml-px border-l border-l-transparent ${leftEdge}` : ""} ${rightEdge ? `border-r-transparent ${rightEdge}` : ""}`;

            return (<button key={index} ref={active ? activeRef : undefined} className={`relative bg-clip-padding custom-condensed text-2xl sm:text-3xl md:text-4xl tracking-wide sm:tracking-normal border-t border-r px-3 sm:px-12 xl:px-16 border-b whitespace-nowrap ${active ? "z-1 border-b-dwhite border-cblack" : "border-b-cblack hover:bg-dwhite-light"} ${edges}`} onClick={(e) => {
                if (active)
                    centerTab(e.currentTarget);
                onChange(index);
            }}>
                {active && index !== 0 && <SelectedEdge position="left"/>}
                {active && index !== last && <SelectedEdge position="right"/>}
                {roundedLeft && <span className={`${CORNER_CLASSNAME} -left-px border-l rounded-tl-media ${cornerColor}`}/>}
                {roundedRight && <span className={`${CORNER_CLASSNAME} -right-px border-r rounded-tr-media ${cornerColor}`}/>}
                {tab}
                {counts?.[index] !== undefined && <span className="font-hairline tracking-normal text-xs sm:text-sm md:text-base align-top ml-1">({counts[index]})</span>}
            </button>);
        })}
        <Side position="right" active={activeTab === last}/>
    </HorizontalScroll>);
}
