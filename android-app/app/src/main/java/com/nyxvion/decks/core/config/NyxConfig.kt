package com.nyxvion.decks.core.config

object NyxConfig {
    const val BASE_HTTP_URL = "https://deck.nyxvion.com"
    const val CONTROL_WS_URL = "wss://deck.nyxvion.com/ws"
    const val SCREEN_WS_URL = "wss://deck.nyxvion.com/ws/screen"

    const val HEARTBEAT_INTERVAL_MS = 15_000L
    const val HEARTBEAT_TIMEOUT_MS = 45_000L

    const val DEFAULT_TOUCHPAD_SENSITIVITY = 1.5f
    const val DEFAULT_TOUCHPAD_ACCELERATION = true
    const val DEFAULT_SCREEN_FPS = 30
    const val DEFAULT_SCREEN_QUALITY = 65
    const val DEFAULT_SCREEN_MAX_WIDTH = 1280
}
