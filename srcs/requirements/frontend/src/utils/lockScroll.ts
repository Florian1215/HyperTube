let locks = 0;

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
