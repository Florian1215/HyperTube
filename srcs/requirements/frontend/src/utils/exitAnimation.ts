import reducedMotion from "@/utils/reducedMotion";

interface iExitOptions {
    keyframes: Keyframe[]
    duration: number
}

/** The clone loses what is not in the attributes: the typed text and the scroll of the lists. */
function copyState(source: HTMLElement, clone: HTMLElement) {
    const sources = [source, ...source.querySelectorAll<HTMLElement>("*")];
    const clones = [clone, ...clone.querySelectorAll<HTMLElement>("*")];

    return () => sources.forEach((element, i) => {
        const copy = clones[i];
        copy.removeAttribute("id");
        if ((element instanceof HTMLInputElement && element.type !== "file") || element instanceof HTMLTextAreaElement)
            (copy as HTMLInputElement).value = element.value;
    });
}

/** A ref that plays an animation when React removes the element: a copy of it, that can't be used, takes its place until the end.
 * To create outside of the components, or the ref would change at each render. */
export default function exitAnimation({keyframes, duration}: iExitOptions) {
    return (node: HTMLElement | null) => () => {
        if (!node || reducedMotion())
            return;
        const clone = node.cloneNode(true) as HTMLElement;
        const rect = node.getBoundingClientRect();
        const {color, fontFamily} = getComputedStyle(node);
        // the page gets its scrollbar back at once: the copy keeps the place it had without it
        const scrollbarWidth = document.documentElement.style.getPropertyValue("--scrollbar-width");
        const scrolls = [...node.querySelectorAll("*")].map((element) => element.scrollTop);
        const restoreState = copyState(node, clone);

        // the strict mode detaches the refs without removing the element
        queueMicrotask(() => {
            if (node.isConnected)
                return;
            restoreState();
            clone.inert = true;
            clone.ariaHidden = "true";
            clone.classList.add("leaving");
            Object.assign(clone.style, {position: "fixed", left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`,
                margin: "0", pointerEvents: "none", color, fontFamily});
            if (scrollbarWidth)
                clone.style.setProperty("--scrollbar-width", scrollbarWidth);
            document.body.append(clone);
            clone.querySelectorAll("*").forEach((element, i) => {
                if (scrolls[i])
                    element.scrollTop = scrolls[i];
            });
            const animation = clone.animate(keyframes, {duration, easing: "ease-in", fill: "forwards"});
            animation.onfinish = () => clone.remove();
            animation.oncancel = () => clone.remove();
        });
    };
}

export const fadeExit = exitAnimation({keyframes: [{opacity: 1}, {opacity: 0}], duration: 180});
export const menuExit = exitAnimation({keyframes: [{opacity: 1}, {opacity: 0, transform: "scale(0.95)"}], duration: 90});
/** Only the background: the bar and the results have their own animations in globals.css. */
export const searchExit = exitAnimation({keyframes: [{}, {backgroundColor: "transparent"}], duration: 220});
