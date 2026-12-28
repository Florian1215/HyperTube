// between two time updates in seconds, one per second when the tab is in the background: more is a move in the video
const MAX_STEP = 3;
// different seconds played for a minute to be watched
const MINUTE_WATCHED = 30;

/** The minutes really played since the player was opened, from 0. The API decides with them whether the video is watched. */
export default class WatchedMinutes {
    private position?: number;
    private readonly seconds = new Set<number>();
    private readonly counts = new Map<number, number>();

    track(position: number) {
        const step = position - (this.position ?? position);
        if (step > 0 && step <= MAX_STEP) {
            for (let second = Math.floor(position - step); second < Math.floor(position); second++) {
                if (this.seconds.has(second))
                    continue;
                this.seconds.add(second);
                const minute = Math.floor(second / 60);
                this.counts.set(minute, (this.counts.get(minute) ?? 0) + 1);
            }
        }
        this.position = position;
    }

    get minutes() {
        return [...this.counts].filter(([, count]) => count >= MINUTE_WATCHED).map(([minute]) => minute);
    }
}
