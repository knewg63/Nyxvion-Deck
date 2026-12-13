package com.nyxvion.decks.data.network

import com.nyxvion.decks.core.config.NyxConfig
import com.nyxvion.decks.data.model.ScreenMeta
import com.nyxvion.decks.data.model.WsCommandEnvelope
import com.nyxvion.decks.data.model.WsIncomingEnvelope
import com.nyxvion.decks.data.screen.DecodedNxFrame
import com.nyxvion.decks.data.screen.NxFrameDecoder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

class ScreenSocketClient(
    private val okHttpClient: OkHttpClient,
    private val baseScreenWsUrl: String = NyxConfig.SCREEN_WS_URL
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val _connectionState = MutableStateFlow(SocketConnectionState.DISCONNECTED)
    val connectionState: StateFlow<SocketConnectionState> = _connectionState.asStateFlow()

    private val _screenMeta = MutableStateFlow<ScreenMeta?>(null)
    val screenMeta: StateFlow<ScreenMeta?> = _screenMeta.asStateFlow()

    private val _decodedFps = MutableStateFlow(0)
    val decodedFps: StateFlow<Int> = _decodedFps.asStateFlow()

    private val frameListener = AtomicReference<((DecodedNxFrame) -> Unit)?>(null)
    private val decoder = NxFrameDecoder { frame ->
        _decodedFps.value = frame.fps
        frameListener.get()?.invoke(frame)
    }

    private var activeToken: String? = null
    private var activeWs: WebSocket? = null
    private val shouldStayConnected = AtomicBoolean(false)
    private var reconnectAttempt = 0
    private var reconnectJob: Job? = null
    private val connectionSerial = AtomicLong(0L)

    private var monitor = 1
    private var fps = NyxConfig.DEFAULT_SCREEN_FPS
    private var quality = NyxConfig.DEFAULT_SCREEN_QUALITY
    private var maxWidth = NyxConfig.DEFAULT_SCREEN_MAX_WIDTH

    fun setFrameListener(listener: ((DecodedNxFrame) -> Unit)?) {
        frameListener.set(listener)
    }

    fun connect(token: String, monitor: Int, fps: Int, quality: Int, maxWidth: Int) {
        if (token.isBlank()) return
        this.monitor = monitor
        this.fps = fps.coerceIn(10, 60)
        this.quality = quality.coerceIn(25, 92)
        this.maxWidth = maxWidth.coerceIn(480, 1920)

        val tokenChanged = activeToken != token
        activeToken = token
        shouldStayConnected.set(true)

        if (!tokenChanged && activeWs != null && _connectionState.value != SocketConnectionState.DISCONNECTED) {
            sendConfig(this.monitor, this.fps, this.quality, this.maxWidth)
            return
        }
        reconnectAttempt = 0
        openSocket()
    }

    fun disconnect() {
        shouldStayConnected.set(false)
        reconnectJob?.cancel()
        connectionSerial.incrementAndGet()
        activeWs?.close(1000, "Screen viewer paused")
        activeWs = null
        _connectionState.value = SocketConnectionState.DISCONNECTED
        _decodedFps.value = 0
    }

    fun release() {
        disconnect()
        decoder.release()
    }

    fun reconnectNow() {
        if (activeToken.isNullOrBlank()) return
        shouldStayConnected.set(true)
        reconnectAttempt = 0
        openSocket()
    }

    private fun openSocket() {
        val token = activeToken ?: return
        if (!shouldStayConnected.get()) return

        reconnectJob?.cancel()
        activeWs?.cancel()
        val serial = connectionSerial.incrementAndGet()
        _connectionState.value = SocketConnectionState.CONNECTING

        val encodedToken = URLEncoder.encode(token, StandardCharsets.UTF_8.name())
        val url =
            "$baseScreenWsUrl?token=$encodedToken&monitor=$monitor&fps=$fps&quality=$quality&max_width=$maxWidth"
        val request = Request.Builder()
            .url(url)
            .header("Authorization", "Bearer $token")
            .build()

        activeWs = okHttpClient.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (serial != connectionSerial.get()) {
                    webSocket.close(1000, "Stale screen socket")
                    return
                }
                reconnectAttempt = 0
                _connectionState.value = SocketConnectionState.CONNECTED
            }

            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                if (serial != connectionSerial.get()) return
                decoder.submit(bytes.toByteArray())
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (serial != connectionSerial.get()) return
                try {
                    val env = NyxJson.decodeFromString<WsIncomingEnvelope>(text)
                    if (env.type == "screen.meta" && env.payload != null) {
                        _screenMeta.value = NyxJson.decodeFromJsonElement<ScreenMeta>(env.payload)
                    }
                } catch (_: Throwable) {
                    // Ignore unknown meta payloads
                }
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

    private fun handleDisconnect(code: Int) {
        activeWs = null
        _connectionState.value = SocketConnectionState.DISCONNECTED
        _decodedFps.value = 0

        if (code == 4001 || code == 401) {
            shouldStayConnected.set(false)
            return
        }
        if (!shouldStayConnected.get()) return

        reconnectJob?.cancel()
        reconnectJob = scope.launch {
            val delays = longArrayOf(1_000L, 2_000L, 4_000L, 8_000L)
            val delayMs = delays[reconnectAttempt.coerceAtMost(delays.lastIndex)]
            reconnectAttempt++
            delay(delayMs)
            if (shouldStayConnected.get()) {
                openSocket()
            }
        }
    }

    fun sendConfig(monitor: Int, fps: Int, quality: Int, maxWidth: Int) {
        this.monitor = monitor
        this.fps = fps.coerceIn(10, 60)
        this.quality = quality.coerceIn(25, 92)
        this.maxWidth = maxWidth.coerceIn(480, 1920)
        sendCommand(
            "screen.config",
            buildJsonObject {
                put("monitor", JsonPrimitive(this@ScreenSocketClient.monitor))
                put("fps", JsonPrimitive(this@ScreenSocketClient.fps))
                put("quality", JsonPrimitive(this@ScreenSocketClient.quality))
                put("max_width", JsonPrimitive(this@ScreenSocketClient.maxWidth))
            }
        )
    }

    fun sendTouchTap(x: Float, y: Float, button: String = "left", count: Int = 1) {
        sendCommand(
            "screen.touch_tap",
            buildJsonObject {
                put("x", JsonPrimitive(x.coerceIn(0f, 1f)))
                put("y", JsonPrimitive(y.coerceIn(0f, 1f)))
                put("button", JsonPrimitive(button))
                put("count", JsonPrimitive(count))
            }
        )
    }

    fun sendTouchDown(x: Float, y: Float, button: String = "left") {
        sendCommand(
            "screen.touch_down",
            buildJsonObject {
                put("x", JsonPrimitive(x.coerceIn(0f, 1f)))
                put("y", JsonPrimitive(y.coerceIn(0f, 1f)))
                put("button", JsonPrimitive(button))
            }
        )
    }

    fun sendTouchMove(x: Float, y: Float, button: String = "left") {
        sendCommand(
            "screen.touch_move",
            buildJsonObject {
                put("x", JsonPrimitive(x.coerceIn(0f, 1f)))
                put("y", JsonPrimitive(y.coerceIn(0f, 1f)))
                put("button", JsonPrimitive(button))
            }
        )
    }

    fun sendTouchUp(x: Float, y: Float, button: String = "left") {
        sendCommand(
            "screen.touch_up",
            buildJsonObject {
                put("x", JsonPrimitive(x.coerceIn(0f, 1f)))
                put("y", JsonPrimitive(y.coerceIn(0f, 1f)))
                put("button", JsonPrimitive(button))
            }
        )
    }

    private fun sendCommand(type: String, payload: JsonObject): Boolean {
        val ws = activeWs ?: return false
        return ws.send(NyxJson.encodeToString(WsCommandEnvelope(type = type, payload = payload)))
    }
}
