package com.hypertube.tv.ui.auth

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.hypertube.tv.AppContainer
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

private const val POLL_DELAY_MS = 3000L

data class LoginState(
    val url: String? = null,
    val code: String? = null,
    val success: Boolean = false,
)

class LoginViewModel(private val container: AppContainer) : ViewModel() {
    private val repository = container.repository
    private val _state = MutableStateFlow(LoginState())
    val state: StateFlow<LoginState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            while (true) {
                val session = request { repository.startTvLogin() }
                if (session == null) {
                    delay(POLL_DELAY_MS)
                    continue
                }
                _state.update { it.copy(url = session.url, code = session.code) }
                if (waitForApproval(session.code))
                    return@launch
            }
        }
    }

    private suspend fun waitForApproval(code: String): Boolean {
        while (true) {
            val status = request { repository.tvLoginStatus(code) }
            val access = status?.access
            if (status?.status == "approved" && access != null) {
                if (request { container.session.login(access, status.refresh) } != null) {
                    _state.update { it.copy(success = true) }
                    return true
                }
                return false
            }
            if (status?.status == "expired")
                return false
            delay(POLL_DELAY_MS)
        }
    }

    private suspend fun <T> request(block: suspend () -> T): T? = try {
        block()
    } catch (error: CancellationException) {
        throw error
    } catch (error: Throwable) {
        null
    }
}
