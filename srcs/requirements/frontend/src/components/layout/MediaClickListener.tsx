"use client";

import {useEffect} from "react";
import {listenToMediaClicks} from "@/utils/clickedMedia";

export default function MediaClickListener() {
    useEffect(() => listenToMediaClicks(), []);

    return null;
}
