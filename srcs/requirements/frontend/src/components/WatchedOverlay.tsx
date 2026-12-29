export default function WatchedOverlay({complete}: {complete: boolean}) {
    return (<div className={`custom-complete-media pointer-events-none transition-opacity duration-700 ease-in-out motion-reduce:transition-none ${complete ? "opacity-100" : "opacity-0"}`}/>);
}
