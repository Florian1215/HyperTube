import React, {useEffect, useRef, useState} from "react";
import Image, {ImageProps} from "next/image";
import {getPreviewUrl, getSharpUrl, getUrlWidth, isGoodConnection, isTmdbImage} from "@/utils/tmdbImage";

// the largest version already loaded of each image: displayed right away the next time, instead of the small one
const sharpUrls = new Map<string, string>();

type tLoadingImage = Omit<ImageProps, "src" | "width"> & {src: string, width: number, placeholderSrc?: string};

/** The images of TMDB are loaded small first, then replaced by the large one when the connection is good.
 * width: about the one of the image on the screen, in CSS px: it gives the size of the small image.
 * The placeholder is an image already loaded, displayed instead of the gray background. */
export default function LoadingImage({src, width, className, alt, placeholderSrc, unoptimized, ...props}: tLoadingImage) {
    const isTmdb = isTmdbImage(src);
    const [loaded, setLoaded] = useState(false);
    // for its src only: the component can receive another one
    const [sharp, setSharp] = useState<{src: string, url: string}>();
    const getUrl = () => {
        const preview = getPreviewUrl(src, width);
        const known = sharp?.src === src ? sharp.url : sharpUrls.get(src);
        return known && getUrlWidth(known) > getUrlWidth(preview) ? known : preview;
    };
    const url = isTmdb ? getUrl() : src;
    const currentSrc = useRef<string>(undefined);

    useEffect(() => {
        currentSrc.current = src;
        return () => {currentSrc.current = undefined;};
    }, [src]);

    const loadSharp = async (image: HTMLImageElement) => {
        const large = getSharpUrl(src, image);

        if (!image.offsetWidth || getUrlWidth(large) <= getUrlWidth(url) || !isGoodConnection(image.currentSrc))
            return;
        const loader = new window.Image();
        loader.src = large;
        try {
            await loader.decode();
        } catch {
            // the small one stays
            return;
        }
        sharpUrls.set(src, large);
        if (currentSrc.current === src)
            setSharp({src, url: large});
    };

    return (<>
        <Image {...props} src={url} width={width} alt={alt} unoptimized={isTmdb || unoptimized} className={(className ?? "") + (loaded ? " opacity-100" : " opacity-0")}
               onLoad={(e) => {
                   setLoaded(true);
                   if (isTmdb)
                       void loadSharp(e.currentTarget);
               }}/>
        {!loaded && <div className="absolute inset-0 size-full pointer-events-none">
            {placeholderSrc ? <PlaceholderImage src={placeholderSrc}/> : <div className="custom-loading"/>}
        </div>}
    </>);
}

export function PlaceholderImage({src}: {src: string}) {
    // eslint-disable-next-line @next/next/no-img-element
    return (<img src={src} alt="" decoding="sync" className="absolute inset-0 size-full object-cover"/>);
}
