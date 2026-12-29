const MAX_STEP = 3;
const MINUTE_WATCHED = 30;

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

    get playedSeconds() {
        return this.seconds.size;
    }

    get minutes() {
        return [...this.counts].filter(([, count]) => count >= MINUTE_WATCHED).map(([minute]) => minute);
    }
}
