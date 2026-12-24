import React, {useEffect, useRef, useState} from "react";
import IconButton from "@/components/ui/Button/IconButton";
import smoothScrollTo from "@/utils/smoothScrollTo";
import {LeftArrowIcon, RightArrowIcon} from "@/components/Icons";

const LINE_CLASSNAME = "absolute inset-y-0 z-10 w-px bg-dblack pointer-events-none";

export default function HorizontalScroll({children, className, borderB=false}: {children: React.ReactNode, className?: string, borderB?: boolean}) {
    const rowRef = useRef<HTMLDivElement>(null);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);

    useEffect(() => {
        const row = rowRef.current;
        if (!row)
            return;
        const update = () => {
            setCanScrollLeft(row.scrollLeft > 1);
            setCanScrollRight(row.scrollLeft + row.clientWidth < row.scrollWidth - 1);
        };
        const observer = new ResizeObserver(update);
        observer.observe(row);
        Array.from(row.children).forEach((child) => observer.observe(child));
        row.addEventListener("scroll", update, {passive: true});
        return () => {
            observer.disconnect();
            row.removeEventListener("scroll", update);
        };
    }, [children]);

    const scroll = (direction: 1 | -1) => {
        const row = rowRef.current;
        if (row)
            smoothScrollTo(row, row.scrollLeft + direction * row.clientWidth * 0.8);
    };

    const showArrows = canScrollLeft || canScrollRight;
    const arrowClassName = borderB ? "self-stretch flex items-center border-b border-b-cblack" : "flex items-center";

    return (<div className={`flex items-center ${borderB ? "" : "gap-2"}`}>
        {showArrows && <div className={`${arrowClassName} ${borderB ? (canScrollLeft ? "pr-2 border-r" : "pr-2.25") : ""}`}>
            <IconButton disabled={!canScrollLeft} onClick={() => scroll(-1)} color="dblack" disabledColor="gray">
                <LeftArrowIcon color="current"/>
            </IconButton>
        </div>}
        {/* the size never depends on the scroll position (the page would shake): the lines are drawn over the row, with the height of its items */}
        <div className="relative flex min-w-0 flex-1">
            <div ref={rowRef} className={`flex min-w-0 flex-1 overflow-x-auto scrollbar-hide ${borderB ? "-my-1 py-1" : "-my-1.5 px-1 py-1.5"} ${className ?? ""}`}>
                {children}
            </div>
            {!borderB && canScrollLeft && <span className={`${LINE_CLASSNAME} left-0`}/>}
            {!borderB && canScrollRight && <span className={`${LINE_CLASSNAME} right-0`}/>}
        </div>
        {showArrows && <div className={`${arrowClassName} ${borderB ? (canScrollRight ? "pl-2 border-l" : "pl-2.25") : ""}`}>
            <IconButton disabled={!canScrollRight} onClick={() => scroll(1)} color="dblack" disabledColor="gray">
                <RightArrowIcon color="current"/>
            </IconButton>
        </div>}
    </div>);
}
