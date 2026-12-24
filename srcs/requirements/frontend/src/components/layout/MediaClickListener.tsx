"use client";

import {useEffect} from "react";
import {listenToMediaClicks} from "@/utils/clickedMedia";

/** Remembers the media clicked, for the opening of its page. */
export default function MediaClickListener() {
    useEffect(() => listenToMediaClicks(), []);

    return null;
}
