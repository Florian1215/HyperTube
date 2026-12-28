import Stars from "@/components/Stars";
import React from "react";
import {iMedia} from "@/types/media";

/** The rating of TMDB, out of 5 like the ones of the users. */
export default function Rating({media, size}: {media?: iMedia, size?: number}) {
    return (<div className="flex items-center">
        {media ? <Stars rating={media.rating / 2} size={size}/> :
            <div className="h-5.5 w-19">
                <div className="custom-loading rounded-media"/>
            </div>
        }
    </div>);
}
