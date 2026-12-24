import {tViewType} from "@/types/utils";
import reducedMotion from "@/utils/reducedMotion";

/** How long (ms) the other view has to be displayed: after that it doesn't slide. */
const MAX_WAIT = 600;
/** How long (ms) the images of the previous view can be used while the ones of the new view load. */
const IMAGE_MAX_AGE = 3000;
const DURATION = 340;
const EASING = "cubic-bezier(0.3, 0, 0.1, 1)";

let previousImages: {images: Map<string, string>, time: number} | undefined;
let removeOldView: (() => void) | undefined;
let searchId = 0;

/** The image of the media in the view just left: already loaded, it's displayed until the one of the new view is there. */
export function getPreviousViewImage(key: string) {
    return previousImages && performance.now() - previousImages.time < IMAGE_MAX_AGE ? previousImages.images.get(key) : undefined;
}

function rememberImages(view: HTMLElement) {
    const images = new Map<string, string>();

    view.querySelectorAll<HTMLElement>("[data-media]").forEach((element) => {
        const image = element.querySelector("img");
        if (image?.naturalWidth)
            images.set(element.dataset.media!, image.currentSrc);
    });
    previousImages = {images, time: performance.now()};
}

/** Both views slide together, side by side. The old one, already removed from the page, is put back in the new one just for that. */
function slide(oldView: HTMLElement, oldRect: DOMRect, newView: HTMLElement, side: 1 | -1) {
    const rect = newView.getBoundingClientRect();
    // the margins of the page are between the two views
    const distance = side * (rect.width + Math.max(rect.left, 0));

    oldView.removeAttribute("data-view");
    oldView.inert = true;
    Object.assign(oldView.style, {
        position: "absolute", margin: "0", overflow: "hidden", pointerEvents: "none",
        top: `${oldRect.top - rect.top}px`, left: `${oldRect.left - rect.left - distance}px`, width: `${oldRect.width}px`,
        // no longer than the screen, or it would make the page scroll
        maxHeight: `${Math.max(window.innerHeight - oldRect.top, 0)}px`,
    });
    newView.style.position = "relative";
    newView.append(oldView);

    const animation = newView.animate({transform: [`translateX(${distance}px)`, "none"]}, {duration: DURATION, easing: EASING});
    const remove = () => {
        oldView.remove();
        newView.style.position = "";
        removeOldView = undefined;
    };
    removeOldView = remove;
    animation.onfinish = () => {
        if (removeOldView === remove)
            remove();
    };
}

/** To call just before changing the view between the grid and the list. name: the one of their data-view attribute.
 * The list comes from the right and the grid from the left, like their buttons. */
export default function startViewTransition(name: string, to: tViewType) {
    const id = ++searchId;
    const start = performance.now();
    const getView = () => document.querySelector<HTMLElement>(`[data-view="${name}"]`);
    const oldView = getView();

    if (!oldView)
        return;
    removeOldView?.();
    rememberImages(oldView);
    if (reducedMotion())
        return;
    const oldRect = oldView.getBoundingClientRect();

    // looks for the new view at each frame, so it's never painted at its final place first
    const search = () => {
        if (id !== searchId || performance.now() - start > MAX_WAIT)
            return;
        const newView = getView();
        if (newView && newView !== oldView)
            slide(oldView, oldRect, newView, to === "list" ? 1 : -1);
        else
            requestAnimationFrame(search);
    };
    requestAnimationFrame(search);
}
