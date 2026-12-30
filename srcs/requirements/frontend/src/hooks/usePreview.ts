import {useEffect} from "react";
import {joinPreview, leavePreview} from "@/services/medias.service";

const START_DELAY = 1000;
const HEARTBEAT = 30000;

function createViewer() {
    return Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) => value.toString(36)).join("-");
}

export default function usePreview(torrentId?: string, episode?: number, season?: number) {
    useEffect(() => {
        if (!torrentId)
            return;
        let viewer = createViewer();
        let timer: ReturnType<typeof setTimeout> | undefined;
        let pending: Promise<void> | undefined;
        let joined = false;
        let stopped = false;

        const join = async () => {
            joined = true;
            try {
                const res = await joinPreview(torrentId, viewer, episode, season);
                if (!res.is_preview && res.status !== "not-downloaded")
                    stopped = true;
            } catch {}
        };
        const beat = async () => {
            clearTimeout(timer);
            if (stopped || pending)
                return;
            if (!joined && document.hidden) {
                timer = setTimeout(beat, START_DELAY);
                return;
            }
            pending = join();
            await pending;
            pending = undefined;
            if (!stopped)
                timer = setTimeout(beat, HEARTBEAT);
        };
        const leave = () => {
            if (joined)
                leavePreview(torrentId, viewer).catch(() => {});
        };
        const resume = (event: PageTransitionEvent) => {
            if (!event.persisted)
                return;
            viewer = createViewer();
            void beat();
        };

        timer = setTimeout(beat, START_DELAY);
        window.addEventListener("pagehide", leave);
        window.addEventListener("pageshow", resume);
        return () => {
            stopped = true;
            clearTimeout(timer);
            window.removeEventListener("pagehide", leave);
            window.removeEventListener("pageshow", resume);
            void Promise.resolve(pending).then(leave);
        };
    }, [torrentId, episode, season]);
}
