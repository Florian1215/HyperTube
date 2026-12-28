package com.hypertube.tv.ui.player

import kotlin.math.floor

// Between two positions in seconds: more is a move in the video
private const val MAX_STEP = 3.0
// Different seconds played for a minute to be watched
private const val MINUTE_WATCHED = 30

// The minutes really played since the player was opened, from 0
class WatchedMinutes {
    private var position: Double? = null
    private val seconds = mutableSetOf<Int>()

    val minutes: List<Int>
        get() = seconds.groupingBy { it / 60 }.eachCount().filterValues { it >= MINUTE_WATCHED }.keys.sorted()

    fun track(newPosition: Double) {
        val last = position ?: newPosition
        val step = newPosition - last
        if (step > 0 && step <= MAX_STEP)
            seconds.addAll(floor(last).toInt() until floor(newPosition).toInt())
        position = newPosition
    }
}
