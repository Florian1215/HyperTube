package com.hypertube.tv.ui.player

import kotlin.math.floor

private const val MAX_STEP = 3.0
private const val MINUTE_WATCHED = 30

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
