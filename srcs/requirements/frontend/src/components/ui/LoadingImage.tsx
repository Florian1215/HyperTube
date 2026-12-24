import React, {useState} from "react";
import Image, {ImageProps} from "next/image";

/** The placeholder is an image already loaded, displayed instead of the gray background. */
export default function LoadingImage({className, alt, placeholderSrc, ...props}: ImageProps & {placeholderSrc?: string}) {
    const [loaded, setLoaded] = useState(false);

    return (<>
        <Image {...props} alt={alt} className={(className ?? "") + (loaded ? " opacity-100" : " opacity-0")} onLoad={() => setLoaded(true)}/>
        {!loaded && <div className="absolute inset-0 size-full pointer-events-none">
            {placeholderSrc ? <PlaceholderImage src={placeholderSrc}/> : <div className="custom-loading"/>}
        </div>}
    </>);
}

export function PlaceholderImage({src}: {src: string}) {
    // eslint-disable-next-line @next/next/no-img-element
    return (<img src={src} alt="" decoding="sync" className="absolute inset-0 size-full object-cover"/>);
}
