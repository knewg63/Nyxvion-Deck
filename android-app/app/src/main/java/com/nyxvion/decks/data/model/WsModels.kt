package com.nyxvion.decks.data.model

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

@Serializable
data class WelcomePayload(
    val device_id: String = "",
    val device_name: String = "",
    val target_agent_id: String? = null,
    val audio: AudioState = AudioState(),
    val now_playing: NowPlayingState = NowPlayingState(),
    val telemetry: TelemetrySnapshot? = null,
    val deck: DeckStore = DeckStore(),
    val agent: AgentStatus = AgentStatus()
)

@Serializable
data class WsIncomingEnvelope(
    val type: String = "",
    val payload: JsonElement? = null,
    val ts: Double? = null,
    val req_id: String? = null
)

@Serializable
data class WsCommandEnvelope(
    val type: String,
    val payload: JsonObject = JsonObject(emptyMap()),
    val req_id: String? = null
)

@Serializable
data class WsErrorPayload(
    val message: String = "İşlem hatası"
)
