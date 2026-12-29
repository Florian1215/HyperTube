package com.hypertube.tv.ui.player

import android.content.Context
import android.media.AudioFormat
import android.media.AudioTimestamp
import android.media.AudioTrack
import android.os.Build
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink

private val unreliableTimestamps = Build.MANUFACTURER.equals("NVIDIA", ignoreCase = true)

@OptIn(UnstableApi::class)
fun renderersFactory(context: Context): DefaultRenderersFactory = object : DefaultRenderersFactory(context) {
    override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioTrackPlaybackParams: Boolean): AudioSink =
        DefaultAudioSink.Builder(context)
            .setEnableFloatOutput(enableFloatOutput)
            .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
            .apply { if (unreliableTimestamps) setAudioTrackProvider { config, attributes, sessionId, _ -> withoutTimestamps(config, attributes, sessionId) } }
            .build()
}

@OptIn(UnstableApi::class)
private fun withoutTimestamps(config: AudioSink.AudioTrackConfig, attributes: androidx.media3.common.AudioAttributes, sessionId: Int): AudioTrack {
    val format = AudioFormat.Builder()
        .setSampleRate(config.sampleRate)
        .setChannelMask(config.channelConfig)
        .setEncoding(config.encoding)
        .build()
    return object : AudioTrack(attributes.audioAttributesV21.audioAttributes, format, config.bufferSize, MODE_STREAM, sessionId) {
        override fun getTimestamp(timestamp: AudioTimestamp): Boolean = false
    }
}
