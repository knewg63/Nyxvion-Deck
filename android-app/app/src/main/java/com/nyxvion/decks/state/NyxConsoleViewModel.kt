package com.nyxvion.decks.state

import android.app.Application
import android.net.Uri
import android.os.Build
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.nyxvion.decks.NyxvionApp
import com.nyxvion.decks.core.config.NyxConfig
import com.nyxvion.decks.core.storage.StoredSession
import com.nyxvion.decks.core.storage.UserSettings
import com.nyxvion.decks.core.util.ParsedPairInput
import com.nyxvion.decks.core.util.PairingUriParser
import com.nyxvion.decks.data.model.AgentMonitor
import com.nyxvion.decks.data.model.AgentStatus
import com.nyxvion.decks.data.model.AudioState
import com.nyxvion.decks.data.model.DeckAction
import com.nyxvion.decks.data.model.DeckButton
import com.nyxvion.decks.data.model.DeckStore
import com.nyxvion.decks.data.model.FileTransferItem
import com.nyxvion.decks.data.model.NowPlayingState
import com.nyxvion.decks.data.model.PowerResult
import com.nyxvion.decks.data.model.ScreenMeta
import com.nyxvion.decks.data.model.TelemetrySnapshot
import com.nyxvion.decks.data.model.TrustedDevice
import com.nyxvion.decks.data.model.UpsertButtonRequest
import com.nyxvion.decks.data.network.ApiHttpException
import com.nyxvion.decks.data.network.ControlEvent
import com.nyxvion.decks.data.network.SocketConnectionState
import com.nyxvion.decks.data.screen.DecodedNxFrame
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class AuthState {
    CHECKING,
    UNAUTHENTICATED,
    AUTHENTICATED
}

enum class MainTab(val title: String) {
    DECK("Deck"),
    TOUCHPAD("Touchpad"),
    MONITOR("Monitör"),
    FILES("Dosyalar"),
    SYSTEM("Sistem")
}

data class ScreenViewerUiState(
    val connectionState: SocketConnectionState = SocketConnectionState.DISCONNECTED,
    val meta: ScreenMeta? = null,
    val decodedFps: Int = 0,
    val activeMonitor: Int = 1,
    val fps: Int = NyxConfig.DEFAULT_SCREEN_FPS,
    val quality: Int = NyxConfig.DEFAULT_SCREEN_QUALITY,
    val maxWidth: Int = NyxConfig.DEFAULT_SCREEN_MAX_WIDTH,
    val touchControlEnabled: Boolean = true
)

data class NyxUiState(
    val authState: AuthState = AuthState.CHECKING,
    val selectedTab: MainTab = MainTab.DECK,
    val session: StoredSession = StoredSession(),
    val settings: UserSettings = UserSettings(),
    val isPairingBusy: Boolean = false,
    val pairingError: String? = null,
    val wsState: SocketConnectionState = SocketConnectionState.DISCONNECTED,
    val agentStatus: AgentStatus = AgentStatus(),
    val deckStore: DeckStore = DeckStore(),
    val audioState: AudioState = AudioState(),
    val nowPlaying: NowPlayingState = NowPlayingState(),
    val telemetry: TelemetrySnapshot? = null,
    val monitors: List<AgentMonitor> = emptyList(),
    val monitorSource: String = "virtual",
    val devices: List<TrustedDevice> = emptyList(),
    val currentDeviceId: String = "",
    val screen: ScreenViewerUiState = ScreenViewerUiState(),
    val fileTransfers: List<FileTransferItem> = emptyList(),
    val lastPowerResult: PowerResult? = null,
    val snackbarMessage: String? = null
)

class NyxConsoleViewModel(application: Application) : AndroidViewModel(application) {
    private val app = application as NyxvionApp
    private val sessionStore = app.sessionStore
    private val api = app.apiClient
    private val controlWs = app.controlSocket
    private val screenWs = app.screenSocket
    private val fileManager = app.fileTransferManager
    val haptics = app.haptics

    private val _uiState = MutableStateFlow(NyxUiState())
    val uiState: StateFlow<NyxUiState> = _uiState.asStateFlow()

    private var screenStreamDesired = false
    private var appInForeground = true

    init {
        observeFlows()
        verifyInitialSession()
    }

    fun defaultDeviceName(): String {
        val manufacturer = Build.MANUFACTURER?.trim().orEmpty()
        val model = Build.MODEL?.trim().orEmpty()
        return when {
            model.isBlank() -> "Android Konsol"
            manufacturer.isNotBlank() && !model.startsWith(manufacturer, ignoreCase = true) ->
                "$manufacturer $model"
            else -> model
        }.take(40)
    }

    private fun observeFlows() {
        viewModelScope.launch {
            sessionStore.settingsFlow.collect { s ->
                _uiState.update { state ->
                    state.copy(
                        settings = s,
                        screen = state.screen.copy(
                            fps = s.screenFps,
                            quality = s.screenQuality,
                            maxWidth = s.screenMaxWidth
                        )
                    )
                }
            }
        }

        viewModelScope.launch {
            controlWs.connectionState.collect { conn ->
                _uiState.update { it.copy(wsState = conn) }
            }
        }

        viewModelScope.launch {
            controlWs.events.collect { event ->
                when (event) {
                    is ControlEvent.Welcome -> {
                        val p = event.payload
                        _uiState.update { state ->
                            state.copy(
                                agentStatus = p.agent,
                                deckStore = p.deck,
                                audioState = p.audio,
                                nowPlaying = p.now_playing,
                                telemetry = p.telemetry ?: state.telemetry,
                                monitors = if (p.agent.monitors.isNotEmpty()) p.agent.monitors else state.monitors,
                                currentDeviceId = p.device_id.ifBlank { state.currentDeviceId }
                            )
                        }
                        if (p.agent.hostname != null || p.target_agent_id != null) {
                            viewModelScope.launch {
                                sessionStore.updateTargetAgent(
                                    targetAgentId = p.target_agent_id,
                                    agentHostname = p.agent.hostname
                                )
                            }
                        }
                    }

                    is ControlEvent.AgentStatusUpdate -> {
                        _uiState.update { state ->
                            state.copy(
                                agentStatus = event.status,
                                monitors = if (event.status.monitors.isNotEmpty()) event.status.monitors else state.monitors
                            )
                        }
                        refreshMonitors()
                    }

                    is ControlEvent.TelemetryUpdate -> {
                        _uiState.update { it.copy(telemetry = event.snapshot) }
                    }

                    is ControlEvent.MediaStateUpdate -> {
                        val m = event.media
                        _uiState.update { state ->
                            state.copy(
                                audioState = AudioState(
                                    volume = m.volume,
                                    muted = m.muted,
                                    supported = m.supported
                                ),
                                nowPlaying = m.now_playing ?: state.nowPlaying
                            )
                        }
                    }

                    is ControlEvent.DeckStoreUpdate -> {
                        _uiState.update { it.copy(deckStore = event.store) }
                    }

                    is ControlEvent.PowerResultUpdate -> {
                        _uiState.update {
                            it.copy(
                                lastPowerResult = event.result,
                                snackbarMessage = event.result.message
                            )
                        }
                    }

                    is ControlEvent.FileOffer -> {
                        val peer = _uiState.value.agentStatus.hostname
                            ?: _uiState.value.session.agentHostname
                            ?: "PC"
                        fileManager.handleIncomingOffer(event.offer, peer)
                    }

                    is ControlEvent.FileChunk -> {
                        fileManager.handleIncomingChunk(event.chunk)
                    }

                    is ControlEvent.FileComplete -> {
                        fileManager.handleIncomingComplete(event.complete) { msg ->
                            haptics.heavyConfirm()
                            showMessage(msg)
                        }
                    }

                    is ControlEvent.FileAck -> {
                        fileManager.handleIncomingAck(event.ack) { msg, ok ->
                            if (ok) haptics.click() else haptics.errorPulse()
                            showMessage(msg)
                        }
                    }

                    is ControlEvent.FileCancel -> {
                        fileManager.handleIncomingCancel(event.cancel)
                    }

                    is ControlEvent.ErrorMessage -> {
                        _uiState.update { it.copy(snackbarMessage = event.message) }
                    }

                    ControlEvent.Unauthorized -> {
                        handleSessionExpired("Oturum süresi doldu veya cihaz yetkisi kaldırıldı.")
                    }
                }
            }
        }

        viewModelScope.launch {
            screenWs.connectionState.collect { conn ->
                _uiState.update { it.copy(screen = it.screen.copy(connectionState = conn)) }
            }
        }

        viewModelScope.launch {
            screenWs.screenMeta.collect { meta ->
                _uiState.update { it.copy(screen = it.screen.copy(meta = meta)) }
            }
        }

        viewModelScope.launch {
            screenWs.decodedFps.collect { fps ->
                _uiState.update { it.copy(screen = it.screen.copy(decodedFps = fps)) }
            }
        }

        viewModelScope.launch {
            fileManager.transfers.collect { list ->
                _uiState.update { it.copy(fileTransfers = list) }
            }
        }
    }

    private fun verifyInitialSession() {
        viewModelScope.launch {
            val stored = sessionStore.getSession()
            if (!stored.hasToken) {
                _uiState.update {
                    it.copy(authState = AuthState.UNAUTHENTICATED, session = stored)
                }
                return@launch
            }

            _uiState.update { it.copy(authState = AuthState.CHECKING, session = stored) }
            val result = api.verify(stored.accessToken)
            result.onSuccess { verify ->
                if (verify.authenticated) {
                    val updated = stored.copy(
                        deviceId = verify.device_id.ifBlank { stored.deviceId },
                        deviceName = verify.device_name.ifBlank { stored.deviceName },
                        targetAgentId = verify.target_agent_id ?: stored.targetAgentId
                    )
                    _uiState.update {
                        it.copy(
                            authState = AuthState.AUTHENTICATED,
                            session = updated,
                            currentDeviceId = updated.deviceId
                        )
                    }
                    onAuthenticated(updated.accessToken)
                } else {
                    handleSessionExpired(null)
                }
            }.onFailure { err ->
                if (err is ApiHttpException && (err.statusCode == 401 || err.statusCode == 403)) {
                    handleSessionExpired("Oturum süresi doldu. Lütfen yeniden eşleştirin.")
                } else {
                    // Network unavailable at startup: allow offline entry with stored session so WS can retry
                    _uiState.update {
                        it.copy(
                            authState = AuthState.AUTHENTICATED,
                            session = stored,
                            currentDeviceId = stored.deviceId,
                            snackbarMessage = "Sunucuya erişilemedi, yeniden bağlanılıyor..."
                        )
                    }
                    onAuthenticated(stored.accessToken)
                }
            }
        }
    }

    private fun onAuthenticated(token: String) {
        controlWs.connect(token)
        refreshDeckProfiles()
        refreshMonitors()
        refreshDevices()
        syncScreenStreamState()
    }

    private fun handleSessionExpired(message: String?) {
        controlWs.disconnect()
        screenWs.disconnect()
        viewModelScope.launch {
            sessionStore.clearSession()
        }
        _uiState.update {
            NyxUiState(
                authState = AuthState.UNAUTHENTICATED,
                settings = it.settings,
                pairingError = message
            )
        }
    }

    fun clearPairingError() {
        _uiState.update { it.copy(pairingError = null) }
    }

    fun consumeSnackbar() {
        _uiState.update { it.copy(snackbarMessage = null) }
    }

    fun showMessage(msg: String) {
        _uiState.update { it.copy(snackbarMessage = msg) }
    }

    fun selectTab(tab: MainTab) {
        _uiState.update { it.copy(selectedTab = tab) }
        screenStreamDesired = (tab == MainTab.MONITOR)
        syncScreenStreamState()
        if (tab == MainTab.MONITOR) {
            refreshMonitors()
        } else if (tab == MainTab.SYSTEM) {
            refreshDevices()
        }
    }

    fun setAppForeground(inForeground: Boolean) {
        appInForeground = inForeground
        syncScreenStreamState()
    }

    private fun syncScreenStreamState() {
        val state = _uiState.value
        if (state.authState == AuthState.AUTHENTICATED && screenStreamDesired && appInForeground) {
            screenWs.connect(
                token = state.session.accessToken,
                monitor = state.screen.activeMonitor,
                fps = state.screen.fps,
                quality = state.screen.quality,
                maxWidth = state.screen.maxWidth
            )
        } else {
            screenWs.disconnect()
        }
    }

    fun setScreenFrameListener(listener: ((DecodedNxFrame) -> Unit)?) {
        screenWs.setFrameListener(listener)
    }

    fun pairWithRawInput(rawInput: String, deviceName: String) {
        val parsed = PairingUriParser.parse(rawInput)
        if (parsed == null) {
            haptics.errorPulse()
            _uiState.update { it.copy(pairingError = "Geçersiz QR kodu veya 6 haneli PIN.") }
            return
        }
        when (parsed) {
            is ParsedPairInput.Pin -> pairInternal(pin = parsed.pin, pairToken = null, deviceName = deviceName)
            is ParsedPairInput.PairToken -> pairInternal(pin = null, pairToken = parsed.token, deviceName = deviceName)
        }
    }

    private fun pairInternal(pin: String?, pairToken: String?, deviceName: String) {
        if (_uiState.value.isPairingBusy) return
        viewModelScope.launch {
            _uiState.update { it.copy(isPairingBusy = true, pairingError = null) }
            val result = api.pair(
                pin = pin,
                pairToken = pairToken,
                deviceName = deviceName.ifBlank { defaultDeviceName() }
            )
            result.onSuccess { resp ->
                haptics.heavyConfirm()
                sessionStore.saveSession(
                    accessToken = resp.access_token,
                    deviceId = resp.device_id,
                    deviceName = resp.device_name,
                    targetAgentId = resp.target_agent_id,
                    agentHostname = resp.agent_hostname
                )
                val stored = StoredSession(
                    accessToken = resp.access_token,
                    deviceId = resp.device_id,
                    deviceName = resp.device_name,
                    targetAgentId = resp.target_agent_id,
                    agentHostname = resp.agent_hostname
                )
                _uiState.update {
                    it.copy(
                        isPairingBusy = false,
                        authState = AuthState.AUTHENTICATED,
                        session = stored,
                        currentDeviceId = resp.device_id,
                        pairingError = null
                    )
                }
                onAuthenticated(resp.access_token)
            }.onFailure { err ->
                haptics.errorPulse()
                _uiState.update {
                    it.copy(
                        isPairingBusy = false,
                        pairingError = err.message ?: "Eşleştirme başarısız oldu."
                    )
                }
            }
        }
    }

    fun switchPc(rawInput: String, onComplete: (Boolean, String?) -> Unit) {
        val token = _uiState.value.session.accessToken
        if (token.isBlank()) {
            onComplete(false, "Aktif oturum bulunamadı.")
            return
        }
        val parsed = PairingUriParser.parse(rawInput)
        if (parsed == null) {
            haptics.errorPulse()
            onComplete(false, "Geçersiz QR kodu veya 6 haneli PIN.")
            return
        }
        viewModelScope.launch {
            val res = when (parsed) {
                is ParsedPairInput.Pin -> api.pairPc(token = token, pin = parsed.pin)
                is ParsedPairInput.PairToken -> api.pairPc(token = token, pairToken = parsed.token)
            }
            res.onSuccess { resp ->
                haptics.heavyConfirm()
                val newHostname = resp.agent?.hostname
                sessionStore.updateTargetAgent(resp.target_agent_id, newHostname)
                _uiState.update { state ->
                    state.copy(
                        session = state.session.copy(
                            targetAgentId = resp.target_agent_id,
                            agentHostname = newHostname
                        ),
                        agentStatus = resp.agent ?: state.agentStatus,
                        snackbarMessage = "Bilgisayar değiştirildi: ${newHostname ?: resp.target_agent_id ?: "Bağlandı"}"
                    )
                }
                refreshMonitors()
                refreshDevices()
                if (screenStreamDesired) {
                    screenWs.reconnectNow()
                }
                onComplete(true, null)
            }.onFailure { err ->
                haptics.errorPulse()
                onComplete(false, err.message ?: "PC değiştirilemedi.")
            }
        }
    }

    fun logout() {
        haptics.click()
        handleSessionExpired(null)
    }

    // ── Deck Operations ──────────────────────────────────────────────────────

    fun refreshDeckProfiles() {
        val token = _uiState.value.session.accessToken
        if (token.isBlank()) return
        viewModelScope.launch {
            api.getDeckProfiles(token).onSuccess { store ->
                _uiState.update { it.copy(deckStore = store) }
            }
        }
    }

    fun activateProfile(profileId: String) {
        val token = _uiState.value.session.accessToken
        if (token.isBlank()) return
        haptics.tick()
        viewModelScope.launch {
            api.activateDeckProfile(token, profileId)
                .onSuccess { store -> _uiState.update { it.copy(deckStore = store) } }
                .onFailure { err -> showMessage(err.message ?: "Profil değiştirilemedi.") }
        }
    }

    fun createProfile(name: String, rows: Int, cols: Int) {
        val token = _uiState.value.session.accessToken
        if (token.isBlank()) return
        haptics.click()
        viewModelScope.launch {
            api.createDeckProfile(token, name, rows, cols)
                .onSuccess { resp ->
                    resp.store?.let { store -> _uiState.update { it.copy(deckStore = store) } }
                }
                .onFailure { err -> showMessage(err.message ?: "Profil oluşturulamadı.") }
        }
    }

    fun updateProfileGrid(profileId: String, name: String?, rows: Int?, cols: Int?) {
        val token = _uiState.value.session.accessToken
        if (token.isBlank()) return
        viewModelScope.launch {
            api.updateDeckProfile(token, profileId, name, rows, cols)
                .onSuccess { resp ->
                    resp.store?.let { store -> _uiState.update { it.copy(deckStore = store) } }
                }
                .onFailure { err -> showMessage(err.message ?: "Profil güncellenemedi.") }
        }
    }

    fun deleteProfile(profileId: String) {
        val token = _uiState.value.session.accessToken
        if (token.isBlank()) return
        viewModelScope.launch {
            api.deleteDeckProfile(token, profileId)
                .onSuccess { store -> _uiState.update { it.copy(deckStore = store) } }
                .onFailure { err -> showMessage(err.message ?: "Profil silinemedi.") }
        }
    }

    fun upsertDeckButton(
        profileId: String,
        buttonId: String?,
        slot: Int,
        label: String,
        icon: String,
        action: DeckAction
    ) {
        val token = _uiState.value.session.accessToken
        if (token.isBlank()) return
        haptics.click()
        viewModelScope.launch {
            api.upsertDeckButton(
                token = token,
                profileId = profileId,
                request = UpsertButtonRequest(
                    id = buttonId,
                    slot = slot,
                    label = label,
                    icon = icon,
                    color = "#E4E4E7",
                    action = action
                )
            ).onSuccess { resp ->
                resp.store?.let { store -> _uiState.update { it.copy(deckStore = store) } }
            }.onFailure { err ->
                showMessage(err.message ?: "Buton kaydedilemedi.")
            }
        }
    }

    fun deleteDeckButton(profileId: String, buttonId: String) {
        val token = _uiState.value.session.accessToken
        if (token.isBlank()) return
        haptics.click()
        viewModelScope.launch {
            api.deleteDeckButton(token, profileId, buttonId)
                .onSuccess { resp ->
                    resp.store?.let { store -> _uiState.update { it.copy(deckStore = store) } }
                }
                .onFailure { err -> showMessage(err.message ?: "Buton silinemedi.") }
        }
    }

    fun executeDeckButton(profileId: String, button: DeckButton) {
        haptics.keyPress()
        controlWs.sendDeckExecute(
            buttonId = button.id,
            profileId = profileId,
            label = button.label,
            action = button.action
        )
    }

    // ── Touchpad & Keyboard ──────────────────────────────────────────────────

    fun sendMouseMove(dx: Float, dy: Float) {
        val s = _uiState.value.settings
        controlWs.sendMouseMove(dx, dy, s.touchpadSensitivity, s.touchpadAcceleration)
    }

    fun sendMouseClick(button: String = "left", count: Int = 1) {
        if (count > 1) haptics.doubleClick() else haptics.click()
        controlWs.sendMouseClick(button, count)
    }

    fun sendMouseDown(button: String = "left") {
        haptics.tick()
        controlWs.sendMouseDown(button)
    }

    fun sendMouseUp(button: String = "left") {
        controlWs.sendMouseUp(button)
    }

    fun sendMouseScroll(dx: Float, dy: Float) {
        controlWs.sendMouseScroll(dx, dy)
    }

    fun updateTouchpadSettings(sensitivity: Float, acceleration: Boolean) {
        viewModelScope.launch {
            sessionStore.updateSettings {
                it.copy(touchpadSensitivity = sensitivity, touchpadAcceleration = acceleration)
            }
        }
    }

    fun sendKeyboardType(text: String) {
        if (text.isEmpty()) return
        haptics.tick()
        controlWs.sendKeyboardType(text)
    }

    fun sendKeyboardTap(key: String) {
        haptics.keyPress()
        controlWs.sendKeyboardTap(key)
    }

    fun sendKeyboardHotkey(keys: List<String>) {
        haptics.keyPress()
        controlWs.sendKeyboardHotkey(keys)
    }

    // ── Monitor & Screen Streaming ───────────────────────────────────────────

    fun refreshMonitors() {
        val token = _uiState.value.session.accessToken
        if (token.isBlank()) return
        viewModelScope.launch {
            api.getMonitors(token).onSuccess { resp ->
                _uiState.update { state ->
                    val validMonitor = if (resp.monitors.any { it.index == state.screen.activeMonitor }) {
                        state.screen.activeMonitor
                    } else {
                        resp.monitors.firstOrNull()?.index ?: 1
                    }
                    state.copy(
                        monitors = resp.monitors,
                        monitorSource = resp.source,
                        screen = state.screen.copy(activeMonitor = validMonitor)
                    )
                }
            }
        }
    }

    fun updateScreenConfig(
        monitor: Int = _uiState.value.screen.activeMonitor,
        fps: Int = _uiState.value.screen.fps,
        quality: Int = _uiState.value.screen.quality,
        maxWidth: Int = _uiState.value.screen.maxWidth
    ) {
        haptics.tick()
        _uiState.update { state ->
            state.copy(
                screen = state.screen.copy(
                    activeMonitor = monitor,
                    fps = fps,
                    quality = quality,
                    maxWidth = maxWidth
                )
            )
        }
        viewModelScope.launch {
            sessionStore.updateSettings {
                it.copy(screenFps = fps, screenQuality = quality, screenMaxWidth = maxWidth)
            }
        }
        screenWs.sendConfig(monitor, fps, quality, maxWidth)
    }

    fun toggleScreenTouchControl() {
        haptics.tick()
        _uiState.update {
            it.copy(screen = it.screen.copy(touchControlEnabled = !it.screen.touchControlEnabled))
        }
    }

    fun reconnectScreenStream() {
        haptics.click()
        screenWs.reconnectNow()
    }

    fun sendScreenTouchTap(x: Float, y: Float, button: String = "left", count: Int = 1) {
        if (button == "right" || count > 1) haptics.click() else haptics.tick()
        screenWs.sendTouchTap(x, y, button, count)
    }

    fun sendScreenTouchDown(x: Float, y: Float) {
        haptics.tick()
        screenWs.sendTouchDown(x, y, "left")
    }

    fun sendScreenTouchMove(x: Float, y: Float) {
        screenWs.sendTouchMove(x, y, "left")
    }

    fun sendScreenTouchUp(x: Float, y: Float) {
        screenWs.sendTouchUp(x, y, "left")
    }

    // ── Media, Audio, Power, Devices ─────────────────────────────────────────

    fun sendMediaAction(action: String) {
        haptics.keyPress()
        controlWs.sendMediaAction(action)
    }

    fun setVolumeLevel(level: Int, withHaptic: Boolean = false) {
        val clamped = level.coerceIn(0, 100)
        if (withHaptic) haptics.tick()
        _uiState.update { state ->
            state.copy(audioState = state.audioState.copy(volume = clamped, muted = if (clamped > 0) false else state.audioState.muted))
        }
        controlWs.sendMediaVolumeLevel(clamped)
    }

    fun stepVolume(delta: Int) {
        haptics.tick()
        controlWs.sendMediaVolumeDelta(delta)
    }

    fun toggleMute() {
        haptics.keyPress()
        controlWs.sendMediaMute(null)
    }

    fun executePower(action: String) {
        haptics.heavyConfirm()
        controlWs.sendPowerExecute(
            action = action,
            confirmed = action != "abort",
            delaySeconds = 5
        )
    }

    fun refreshDevices() {
        val token = _uiState.value.session.accessToken
        if (token.isBlank()) return
        viewModelScope.launch {
            api.getDevices(token).onSuccess { resp ->
                _uiState.update { state ->
                    state.copy(
                        devices = resp.trusted_devices,
                        currentDeviceId = resp.current_device_id.ifBlank { state.currentDeviceId }
                    )
                }
            }
        }
    }

    fun revokeDevice(deviceId: String) {
        val token = _uiState.value.session.accessToken
        if (token.isBlank()) return
        haptics.click()
        viewModelScope.launch {
            api.revokeDevice(token, deviceId)
                .onSuccess {
                    if (deviceId == _uiState.value.currentDeviceId) {
                        handleSessionExpired("Bu cihazın oturumu sonlandırıldı.")
                    } else {
                        refreshDevices()
                        showMessage("Cihaz yetkisi kaldırıldı.")
                    }
                }
                .onFailure { err -> showMessage(err.message ?: "Cihaz kaldırılamadı.") }
        }
    }

    // ── File Transfer ────────────────────────────────────────────────────────

    fun sendFiles(uris: List<Uri>) {
        if (uris.isEmpty()) return
        val state = _uiState.value
        if (state.wsState != SocketConnectionState.CONNECTED) {
            haptics.errorPulse()
            showMessage("Dosya göndermek için sunucu bağlantısı gerekli.")
            return
        }
        val peer = state.agentStatus.hostname ?: state.session.agentHostname ?: "PC"
        haptics.click()
        uris.forEach { uri ->
            fileManager.sendUri(
                uri = uri,
                peerName = peer,
                onError = { err ->
                    haptics.errorPulse()
                    showMessage(err)
                },
                onCompleteHaptic = { haptics.tick() }
            )
        }
    }

    fun cancelFileTransfer(transferId: String) {
        haptics.tick()
        fileManager.cancelOutgoing(transferId)
    }

    fun clearFinishedTransfers() {
        haptics.tick()
        fileManager.clearFinished()
    }

    override fun onCleared() {
        super.onCleared()
        fileManager.release()
        screenWs.release()
        controlWs.disconnect()
    }
}
