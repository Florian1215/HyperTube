package com.hypertube.tv.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

class ThemeStore(context: Context) {
    private val prefs = context.getSharedPreferences("settings", Context.MODE_PRIVATE)

    private val _dark = MutableStateFlow(if (prefs.contains(DARK)) prefs.getBoolean(DARK, true) else null)
    val dark: StateFlow<Boolean?> = _dark.asStateFlow()

    fun setDark(dark: Boolean) {
        prefs.edit().putBoolean(DARK, dark).apply()
        _dark.value = dark
    }

    private val _hiddenUpdate = MutableStateFlow(prefs.getString(HIDDEN_UPDATE, null))
    val hiddenUpdate: StateFlow<String?> = _hiddenUpdate.asStateFlow()

    fun hideUpdate(version: String) {
        prefs.edit().putString(HIDDEN_UPDATE, version).apply()
        _hiddenUpdate.value = version
    }

    private companion object {
        const val HIDDEN_UPDATE = "hidden_update"
        const val DARK = "dark"
    }
}
