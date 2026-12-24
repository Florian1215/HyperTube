import {useEffect, useState} from "react";

const MAX_WIDTHS = ["max-w-1/10", "max-w-3/10", "max-w-5/10", "max-w-7/10", "max-w-9/10"];

/** A title placeholder; its width is random unless fixedWidth is given (keeps the layout consistent between loads). */
export default function LoadingText({center=false, fixedWidth}: {center?: boolean, fixedWidth?: string}) {
    const [randomWidth, setRandomWidth] = useState("max-w-1/2");

    useEffect(() => {
        if (fixedWidth)
            return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setRandomWidth(MAX_WIDTHS[Math.floor(Math.random() * MAX_WIDTHS.length)]);
    }, [fixedWidth]);

    return (<div className="h-8 sm:h-15 xl:h-20 w-full">
        <div className={`custom-loading rounded-media ${fixedWidth ?? randomWidth} ${center ? "mx-auto" : ""}`} />
    </div>);
}
