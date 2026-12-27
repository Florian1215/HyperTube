import React from "react";
import HorizontalScroll from "@/components/ui/HorizontalScroll";

const CORNER_CLASSNAME = "absolute -top-px size-(--radius-media) border-t pointer-events-none";

/** The line next to the tabs: it curves up to the edge of the first tab, or down from the edge of the last one. */
function Side({position, active}: {position: "left" | "right", active: boolean}) {
    const left = position === "left";

    return (<div className={`relative flex-1 min-w-6 sm:min-w-8 md:min-w-10 lg:min-w-12 pointer-events-none ${left ? "" : "-ml-px"}`}>
        {/* stops under the top corner, drawn by the tab */}
        <span className={`absolute inset-x-0 bottom-0 top-(--radius-media) border-b border-b-cblack ${left ? "border-r rounded-br-media" : "border-l rounded-bl-media"} ${active ? "border-cblack" : ""}`}/>
        {/* the line under a tab that is not selected goes on under the curve */}
        {!active && <span className={`absolute bottom-0 h-px w-(--radius-media) bg-cblack ${left ? "right-0" : "left-0"}`}/>}
    </div>);
}

/** The edge between the selected tab and the one next to it: down from the rounded corner of the selected tab, then curved to the line under the other one. */
function SelectedEdge({position}: {position: "left" | "right"}) {
    const left = position === "left";
    const edge = left ? "-left-px" : "-right-px";

    return (<>
        {/* the line above the other tab goes on over the corner */}
        <span className={`absolute -top-px h-px w-(--radius-media) bg-dblack pointer-events-none ${edge}`}/>
        <span className={`absolute inset-y-[calc(var(--radius-media)-1px)] w-px bg-cblack pointer-events-none ${edge}`}/>
        <span className={`absolute -bottom-px size-(--radius-media) border-b border-cblack pointer-events-none ${left ? "right-full border-r rounded-br-media" : "left-full border-l rounded-bl-media"}`}/>
    </>);
}

export default function Tabs({tabs, counts, activeTab, onChange}: {tabs: string[], counts?: (number | undefined)[], activeTab: number, onChange: (index: number) => void}) {
    const last = tabs.length - 1;

    return (<HorizontalScroll className="h-12 sm:h-16" borderB={true}>
        <Side position="left" active={activeTab === 0}/>
        {tabs.map((tab, index) => {
            const active = activeTab === index;
            const cornerColor = active ? "border-cblack" : "";
            // only the selected tab and the ends of the row have rounded corners at the top
            const roundedLeft = index === 0 || active;
            const roundedRight = index === last || active;
            // the edges are drawn by the corners, the sides and the selected tab. The tabs next to it make space for its curves at the bottom
            const leftEdge = roundedLeft ? "rounded-tl-media" : activeTab === index - 1 ? "rounded-bl-media" : undefined;
            const rightEdge = `${roundedRight ? "rounded-tr-media" : ""} ${activeTab === index + 1 ? "rounded-br-media" : ""}`.trim();
            const edges = `${leftEdge ? `-ml-px border-l border-l-transparent ${leftEdge}` : ""} ${rightEdge ? `border-r-transparent ${rightEdge}` : ""}`;

            return (<button key={index} className={`relative bg-clip-padding custom-condensed text-2xl sm:text-3xl md:text-4xl tracking-wide sm:tracking-normal border-t border-r px-3 sm:px-12 xl:px-16 border-b whitespace-nowrap ${active ? "z-1 border-b-dwhite border-cblack" : "border-b-cblack hover:bg-dwhite-light"} ${edges}`} onClick={() => onChange(index)}>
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
