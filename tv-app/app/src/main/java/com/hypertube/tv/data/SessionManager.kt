package com.hypertube.tv.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

val ACCENTS = listOf("yellow", "pink", "green", "purple", "blue", "red")

const val MAX_ACCOUNTS = 5

class SessionManager(private val repository: Repository, private val tokens: TokenStore, private val scope: CoroutineScope) {
    private val _user = MutableStateFlow(tokens.current?.user)
    val user: StateFlow<User?> = _user.asStateFlow()

    private val _accounts = MutableStateFlow(tokens.accounts.map { it.user })
    val accounts: StateFlow<List<User>> = _accounts.asStateFlow()

    private val _restoring = MutableStateFlow(tokens.access != null)
    val restoring: StateFlow<Boolean> = _restoring.asStateFlow()

    val defaultAccent = ACCENTS.random()

    init {
        if (tokens.access != null)
            scope.launch {
                refreshUser()
                _restoring.value = false
                repository.notifyChanged()
            }
    }

    suspend fun login(access: String, refresh: String?) {
        tokens.begin(Token(access, refresh))
        val user = try {
            repository.me()
        } catch (error: Throwable) {
            tokens.cancel()
            throw error
        }
        tokens.add(user)
        publish()
        repository.notifyChanged()
    }

    fun switchTo(id: Int) {
        if (id == _user.value?.id)
            return
        tokens.select(id)
        publish()
        repository.notifyChanged()
        scope.launch { refreshUser() }
    }

    fun switchToGuest() {
        if (_user.value == null)
            return
        tokens.selectGuest()
        publish()
        repository.notifyChanged()
    }

    fun logout() {
        val id = _user.value?.id ?: return
        val refresh = tokens.current?.refresh
        tokens.remove(id)
        publish()
        repository.notifyChanged()
        refresh?.let { scope.launch { repository.logout(it) } }
    }

    fun onSessionExpired() {
        publish()
        repository.notifyChanged()
    }

    private suspend fun refreshUser() {
        try {
            tokens.update(repository.me())
            publish()
        } catch (error: CancellationException) {
            throw error
        } catch (error: Throwable) {
        }
    }

    private fun publish() {
        _user.value = tokens.current?.user
        _accounts.value = tokens.accounts.map { it.user }
    }
}
