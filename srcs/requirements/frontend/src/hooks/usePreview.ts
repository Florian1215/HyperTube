import {useEffect} from "react";
import {joinPreview} from "@/services/medias.service";

const START_DELAY = 1000;
const RETRY_DELAY = 30000;

function createViewer() {
    return Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) => value.toString(36)).join("-");
}

export default function usePreview(torrentId?: string, episode?: number, season?: number) {
    useEffect(() => {
        if (!torrentId)
            return;
        let viewer = createViewer();
        let timer: ReturnType<typeof setTimeout> | undefined;
        let pending = false;
        let started = false;
        let closed = false;

        const start = async () => {
            clearTimeout(timer);
            if (closed || started || pending)
                return;
            if (document.hidden) {
                timer = setTimeout(start, START_DELAY);
                return;
            }
            pending = true;
            try {
                const res = await joinPreview(torrentId, viewer, episode, season);
                started = res.status !== "not-downloaded";
            } catch {}
            pending = false;
            if (!closed && !started)
                timer = setTimeout(start, RETRY_DELAY);
        };
        const resume = (event: PageTransitionEvent) => {
            if (!event.persisted)
                return;
            viewer = createViewer();
            started = false;
            void start();
        };

        timer = setTimeout(start, START_DELAY);
        window.addEventListener("pageshow", resume);
        return () => {
            closed = true;
            clearTimeout(timer);
            window.removeEventListener("pageshow", resume);
        };
    }, [torrentId, episode, season]);
}
