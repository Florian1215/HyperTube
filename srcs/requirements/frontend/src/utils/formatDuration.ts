/** A duration in seconds with its units: 45 s, 2 min 5 s, 1 h 12 min. Its spaces are non-breaking: it's never cut at the end of a line. */
export default function formatDuration(seconds: number) {
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const parts = hours > 0 ? [[hours, "h"], [minutes % 60, "min"]] : [[minutes, "min"], [seconds % 60, "s"]];

    return parts.filter(([value]) => value).map(([value, unit]) => `${value}\u00a0${unit}`).join("\u00a0") || "0\u00a0s";
}
