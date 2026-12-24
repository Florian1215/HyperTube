/** Darkens the image of a watched media: it fades in when the media is marked as watched, not when the page opens. */
export default function WatchedOverlay({complete}: {complete: boolean}) {
    return (<div className={`custom-complete-media pointer-events-none transition-opacity duration-700 ease-in-out motion-reduce:transition-none ${complete ? "opacity-100" : "opacity-0"}`}/>);
}
