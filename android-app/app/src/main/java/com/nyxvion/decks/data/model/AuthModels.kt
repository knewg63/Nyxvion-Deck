package com.nyxvion.decks.data.model

import kotlinx.serialization.Serializable

@Serializable
data class PairRequest(
    val pin: String? = null,
    val pair_token: String? = null,
    val device_name: String
)

@Serializable
data class PairResponse(
    val access_token: String,
    val token_type: String = "bearer",
    val device_id: String,
    val device_name: String,
    val target_agent_id: String? = null,
    val agent_hostname: String? = null
)

@Serializable
data class PairPcRequest(
    val pin: String? = null,
    val pair_token: String? = null
)

@Serializable
data class PairPcResponse(
    val bound: Boolean = false,
    val target_agent_id: String? = null,
    val agent: AgentStatus? = null
)

@Serializable
data class VerifyResponse(
    val authenticated: Boolean = false,
    val device_id: String = "",
    val device_name: String = "",
    val paired_at: Double? = null,
    val target_agent_id: String? = null
)

@Serializable
data class TrustedDevice(
    val device_id: String = "",
    val device_name: String = "",
    val paired_at: Double? = null,
    val ip_address: String? = null,
    val target_agent_id: String? = null,
    val online: Boolean = false
)

@Serializable
data class DevicesResponse(
    val current_device_id: String = "",
    val trusted_devices: List<TrustedDevice> = emptyList()
)

@Serializable
data class RevokeDeviceResponse(
    val revoked: Boolean = false,
    val device_id: String = ""
)

@Serializable
data class ApiErrorBody(
    val detail: String? = null,
    val message: String? = null
)
