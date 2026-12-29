import React, {useEffect, useRef, useState} from "react";
import Image, {ImageProps} from "next/image";
import {getPreviewUrl, getSharpUrl, getUrlWidth, isGoodConnection, isTmdbImage} from "@/utils/tmdbImage";

const sharpUrls = new Map<string, string>();

type tLoadingImage = Omit<ImageProps, "src" | "width"> & {src: string, width: number, placeholderSrc?: string};

export default function LoadingImage({src, width, className, alt, placeholderSrc, unoptimized, ...props}: tLoadingImage) {
    const isTmdb = isTmdbImage(src);
    const [loaded, setLoaded] = useState(false);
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
