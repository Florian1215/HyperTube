let locks = 0;

/** Stops the scroll of the page behind a modal, and returns the function that gives it back.
 * The page keeps the width of the hidden scrollbar on its right (--scrollbar-width), so nothing moves. */
export default function lockScroll() {
    if (locks++ === 0) {
        const width = window.innerWidth - document.documentElement.clientWidth;
        document.documentElement.style.setProperty("--scrollbar-width", `${width}px`);
        document.body.style.overflow = "hidden";
    }

    return () => {
        if (--locks > 0)
            return;
        document.body.style.overflow = "";
        document.documentElement.style.removeProperty("--scrollbar-width");
    };
}
