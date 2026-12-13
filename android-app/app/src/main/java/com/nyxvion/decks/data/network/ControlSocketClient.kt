package com.nyxvion.decks.data.network

import com.nyxvion.decks.core.config.NyxConfig
import com.nyxvion.decks.data.model.AgentStatus
import com.nyxvion.decks.data.model.DeckAction
import com.nyxvion.decks.data.model.DeckStore
import com.nyxvion.decks.data.model.FileAckPayload
import com.nyxvion.decks.data.model.FileCancelPayload
import com.nyxvion.decks.data.model.FileChunkPayload
import com.nyxvion.decks.data.model.FileCompletePayload
import com.nyxvion.decks.data.model.FileOfferPayload
import com.nyxvion.decks.data.model.MediaStatePayload
import com.nyxvion.decks.data.model.PowerResult
import com.nyxvion.decks.data.model.TelemetrySnapshot
import com.nyxvion.decks.data.model.WelcomePayload
import com.nyxvion.decks.data.model.WsCommandEnvelope
import com.nyxvion.decks.data.model.WsErrorPayload
import com.nyxvion.decks.data.model.WsIncomingEnvelope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

enum class SocketConnectionState {
    DISCONNECTED,
    CONNECTING,
    CONNECTED
}

sealed interface ControlEvent {
    data class Welcome(val payload: WelcomePayload) : ControlEvent
    data class AgentStatusUpdate(val status: AgentStatus) : ControlEvent
    data class TelemetryUpdate(val snapshot: TelemetrySnapshot) : ControlEvent
    data class MediaStateUpdate(val media: MediaStatePayload) : ControlEvent
    data class DeckStoreUpdate(val store: DeckStore) : ControlEvent
    data class PowerResultUpdate(val result: PowerResult) : ControlEvent
    data class FileOffer(val offer: FileOfferPayload) : ControlEvent
    data class FileChunk(val chunk: FileChunkPayload) : ControlEvent
    data class FileComplete(val complete: FileCompletePayload) : ControlEvent
    data class FileAck(val ack: FileAckPayload) : ControlEvent
    data class FileCancel(val cancel: FileCancelPayload) : ControlEvent
    data class ErrorMessage(val message: String) : ControlEvent
    data object Unauthorized : ControlEvent
}

class ControlSocketClient(
    private val okHttpClient: OkHttpClient,
    private val baseWsUrl: String = NyxConfig.CONTROL_WS_URL
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val _connectionState = MutableStateFlow(SocketConnectionState.DISCONNECTED)
    val connectionState: StateFlow<SocketConnectionState> = _connectionState.asStateFlow()

    private val _events = MutableSharedFlow<ControlEvent>(extraBufferCapacity = 64)
    val events: SharedFlow<ControlEvent> = _events.asSharedFlow()

    private var activeToken: String? = null
    private var activeWs: WebSocket? = null
    private val shouldStayConnected = AtomicBoolean(false)
    private var reconnectAttempt = 0
    private var reconnectJob: Job? = null
    private var heartbeatJob: Job? = null
    private val lastPongMs = AtomicLong(0L)
    private val connectionSerial = AtomicLong(0L)

    fun connect(token: String) {
        if (token.isBlank()) return
        val tokenChanged = activeToken != token
        activeToken = token
        shouldStayConnected.set(true)
        if (!tokenChanged && activeWs != null && _connectionState.value != SocketConnectionState.DISCONNECTED) {
            return
        }
        reconnectAttempt = 0
        openSocket()
    }

    fun disconnect() {
        shouldStayConnected.set(false)
        reconnectJob?.cancel()
        heartbeatJob?.cancel()
        connectionSerial.incrementAndGet()
        activeWs?.close(1000, "Client closed")
        activeWs = null
        activeToken = null
        _connectionState.value = SocketConnectionState.DISCONNECTED
    }

    private fun openSocket() {
        val token = activeToken ?: return
        if (!shouldStayConnected.get()) return

        reconnectJob?.cancel()
        heartbeatJob?.cancel()
        activeWs?.cancel()

        val serial = connectionSerial.incrementAndGet()
        _connectionState.value = SocketConnectionState.CONNECTING

        val encodedToken = URLEncoder.encode(token, StandardCharsets.UTF_8.name())
        val request = Request.Builder()
            .url("$baseWsUrl?token=$encodedToken")
            .header("Authorization", "Bearer $token")
            .build()

        activeWs = okHttpClient.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (serial != connectionSerial.get()) {
                    webSocket.close(1000, "Stale socket")
                    return
                }
                reconnectAttempt = 0
                lastPongMs.set(System.currentTimeMillis())
                _connectionState.value = SocketConnectionState.CONNECTED
                startHeartbeat(serial, webSocket)
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (serial != connectionSerial.get()) return
                handleIncomingMessage(text)
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(code, reason)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (serial != connectionSerial.get()) return
                handleDisconnect(code)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (serial != connectionSerial.get()) return
                handleDisconnect(response?.code ?: -1)
            }
        })
    }

    private fun startHeartbeat(serial: Long, ws: WebSocket) {
        heartbeatJob?.cancel()
        heartbeatJob = scope.launch {
            while (isActive && serial == connectionSerial.get() && shouldStayConnected.get()) {
                delay(NyxConfig.HEARTBEAT_INTERVAL_MS)
                if (serial != connectionSerial.get() || !shouldStayConnected.get()) break
                val sincePong = System.currentTimeMillis() - lastPongMs.get()
                if (sincePong > NyxConfig.HEARTBEAT_TIMEOUT_MS) {
                    ws.cancel()
                    handleDisconnect(-1)
                    break
                }
                ws.send("""{"type":"ping"}""")
            }
        }
    }

    private fun handleDisconnect(code: Int) {
        heartbeatJob?.cancel()
        activeWs = null
        _connectionState.value = SocketConnectionState.DISCONNECTED

        if (code == 4001 || code == 401) {
            shouldStayConnected.set(false)
            _events.tryEmit(ControlEvent.Unauthorized)
            return
        }

        if (!shouldStayConnected.get()) return

        reconnectJob?.cancel()
        reconnectJob = scope.launch {
            val delays = longArrayOf(1_000L, 2_000L, 4_000L, 8_000L, 15_000L)
            val delayMs = delays[reconnectAttempt.coerceAtMost(delays.lastIndex)]
            reconnectAttempt++
            delay(delayMs)
            if (shouldStayConnected.get()) {
                openSocket()
            }
        }
    }

    private fun handleIncomingMessage(text: String) {
        try {
            val envelope = NyxJson.decodeFromString<WsIncomingEnvelope>(text)
            val payloadEl = envelope.payload
            when (envelope.type) {
                "pong" -> {
                    lastPongMs.set(System.currentTimeMillis())
                }
                "welcome" -> if (payloadEl != null) {
                    lastPongMs.set(System.currentTimeMillis())
                    _events.tryEmit(ControlEvent.Welcome(NyxJson.decodeFromJsonElement(payloadEl)))
                }
                "agent.status" -> if (payloadEl != null) {
                    _events.tryEmit(ControlEvent.AgentStatusUpdate(NyxJson.decodeFromJsonElement(payloadEl)))
                }
                "system.telemetry" -> if (payloadEl != null) {
                    _events.tryEmit(ControlEvent.TelemetryUpdate(NyxJson.decodeFromJsonElement(payloadEl)))
                }
                "media.state" -> if (payloadEl != null) {
                    _events.tryEmit(ControlEvent.MediaStateUpdate(NyxJson.decodeFromJsonElement(payloadEl)))
                }
                "deck.profiles" -> if (payloadEl != null) {
                    _events.tryEmit(ControlEvent.DeckStoreUpdate(NyxJson.decodeFromJsonElement(payloadEl)))
                }
                "power.result" -> if (payloadEl != null) {
                    _events.tryEmit(ControlEvent.PowerResultUpdate(NyxJson.decodeFromJsonElement(payloadEl)))
                }
                "file.offer" -> if (payloadEl != null) {
                    _events.tryEmit(ControlEvent.FileOffer(NyxJson.decodeFromJsonElement(payloadEl)))
                }
                "file.chunk" -> if (payloadEl != null) {
                    _events.tryEmit(ControlEvent.FileChunk(NyxJson.decodeFromJsonElement(payloadEl)))
                }
                "file.complete" -> if (payloadEl != null) {
                    _events.tryEmit(ControlEvent.FileComplete(NyxJson.decodeFromJsonElement(payloadEl)))
                }
                "file.ack" -> if (payloadEl != null) {
                    _events.tryEmit(ControlEvent.FileAck(NyxJson.decodeFromJsonElement(payloadEl)))
                }
                "file.cancel" -> if (payloadEl != null) {
                    _events.tryEmit(ControlEvent.FileCancel(NyxJson.decodeFromJsonElement(payloadEl)))
                }
                "error" -> if (payloadEl != null) {
                    val err = NyxJson.decodeFromJsonElement<WsErrorPayload>(payloadEl)
                    _events.tryEmit(ControlEvent.ErrorMessage(err.message))
                }
            }
        } catch (_: Throwable) {
            // Ignore malformed or unrecognized server packets safely
        }
    }

    private fun sendCommand(type: String, payload: JsonObject = JsonObject(emptyMap())): Boolean {
        val ws = activeWs ?: return false
        val raw = NyxJson.encodeToString(WsCommandEnvelope(type = type, payload = payload))
        return ws.send(raw)
    }

    fun sendMouseMove(dx: Float, dy: Float, sensitivity: Float, acceleration: Boolean) {
        sendCommand(
            "mouse.move",
            buildJsonObject {
                put("dx", JsonPrimitive(dx))
                put("dy", JsonPrimitive(dy))
                put("sensitivity", JsonPrimitive(sensitivity))
                put("acceleration", JsonPrimitive(acceleration))
            }
        )
    }

    fun sendMouseClick(button: String = "left", count: Int = 1) {
        sendCommand(
            "mouse.click",
            buildJsonObject {
                put("button", JsonPrimitive(button))
                put("count", JsonPrimitive(count))
            }
        )
    }

    fun sendMouseDown(button: String = "left") {
        sendCommand("mouse.down", buildJsonObject { put("button", JsonPrimitive(button)) })
    }

    fun sendMouseUp(button: String = "left") {
        sendCommand("mouse.up", buildJsonObject { put("button", JsonPrimitive(button)) })
    }

    fun sendMouseScroll(dx: Float, dy: Float) {
        sendCommand(
            "mouse.scroll",
            buildJsonObject {
                put("dx", JsonPrimitive(dx))
                put("dy", JsonPrimitive(dy))
            }
        )
    }

    fun sendKeyboardType(text: String) {
        if (text.isEmpty()) return
        sendCommand("keyboard.type", buildJsonObject { put("text", JsonPrimitive(text)) })
    }

    fun sendKeyboardTap(key: String) {
        sendCommand("keyboard.tap", buildJsonObject { put("key", JsonPrimitive(key)) })
    }

    fun sendKeyboardHotkey(keys: List<String>) {
        if (keys.isEmpty()) return
        sendCommand(
            "keyboard.hotkey",
            buildJsonObject {
                put("keys", JsonArray(keys.map { JsonPrimitive(it) }))
            }
        )
    }

    fun sendMediaAction(action: String) {
        sendCommand("media.action", buildJsonObject { put("action", JsonPrimitive(action)) })
    }

    fun sendMediaVolumeLevel(level: Int) {
        sendCommand(
            "media.volume",
            buildJsonObject { put("level", JsonPrimitive(level.coerceIn(0, 100))) }
        )
    }

    fun sendMediaVolumeDelta(delta: Int) {
        sendCommand("media.volume", buildJsonObject { put("delta", JsonPrimitive(delta)) })
    }

    fun sendMediaMute(muted: Boolean? = null) {
        val payload = if (muted == null) {
            JsonObject(emptyMap())
        } else {
            buildJsonObject { put("muted", JsonPrimitive(muted)) }
        }
        sendCommand("media.mute", payload)
    }

    fun sendDeckExecute(buttonId: String, profileId: String, label: String, action: DeckAction) {
        sendCommand(
            "deck.execute",
            buildJsonObject {
                put("button_id", JsonPrimitive(buttonId))
                put("profile_id", JsonPrimitive(profileId))
                put("label", JsonPrimitive(label))
                put("action", buildJsonObject {
                    put("type", JsonPrimitive(action.type))
                    action.target?.let { put("target", JsonPrimitive(it)) }
                    action.text?.let { put("text", JsonPrimitive(it)) }
                    action.keys?.let { keys ->
                        put("keys", JsonArray(keys.map { JsonPrimitive(it) }))
                    }
                    action.obs_url?.let { put("obs_url", JsonPrimitive(it)) }
                    action.obs_password?.let { put("obs_password", JsonPrimitive(it)) }
                    action.scene_name?.let { put("scene_name", JsonPrimitive(it)) }
                })
            }
        )
    }

    fun sendPowerExecute(action: String, confirmed: Boolean, delaySeconds: Int = 5) {
        sendCommand(
            "power.execute",
            buildJsonObject {
                put("action", JsonPrimitive(action))
                put("confirmed", JsonPrimitive(confirmed))
                put("delay_seconds", JsonPrimitive(delaySeconds))
            }
        )
    }

    fun sendFileOffer(transferId: String, name: String, size: Long, totalChunks: Int): Boolean {
        return sendCommand(
            "file.offer",
            buildJsonObject {
                put("transfer_id", JsonPrimitive(transferId))
                put("name", JsonPrimitive(name))
                put("size", JsonPrimitive(size))
                put("total_chunks", JsonPrimitive(totalChunks))
            }
        )
    }

    fun sendFileChunk(transferId: String, index: Int, dataB64: String): Boolean {
        return sendCommand(
            "file.chunk",
            buildJsonObject {
                put("transfer_id", JsonPrimitive(transferId))
                put("index", JsonPrimitive(index))
                put("data_b64", JsonPrimitive(dataB64))
            }
        )
    }

    fun sendFileComplete(transferId: String, name: String, size: Long): Boolean {
        return sendCommand(
            "file.complete",
            buildJsonObject {
                put("transfer_id", JsonPrimitive(transferId))
                put("name", JsonPrimitive(name))
                put("size", JsonPrimitive(size))
            }
        )
    }

    fun sendFileAck(transferId: String, status: String, name: String? = null, message: String? = null): Boolean {
        return sendCommand(
            "file.ack",
            buildJsonObject {
                put("transfer_id", JsonPrimitive(transferId))
                put("status", JsonPrimitive(status))
                name?.let { put("name", JsonPrimitive(it)) }
                message?.let { put("message", JsonPrimitive(it)) }
            }
        )
    }

    fun queuedSizeBytes(): Long = activeWs?.queueSize() ?: 0L

    fun sendFileCancel(transferId: String): Boolean {
        return sendCommand(
            "file.cancel",
            buildJsonObject {
                put("transfer_id", JsonPrimitive(transferId))
            }
        )
    }
}
