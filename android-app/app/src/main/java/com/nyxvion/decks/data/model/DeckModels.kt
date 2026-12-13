package com.nyxvion.decks.data.model

import kotlinx.serialization.Serializable

@Serializable
data class DeckAction(
    val type: String = "hotkey",
    val target: String? = null,
    val args: List<String>? = null,
    val keys: List<String>? = null,
    val text: String? = null,
    val obs_url: String? = null,
    val obs_password: String? = null,
    val scene_name: String? = null
)

@Serializable
data class DeckButton(
    val id: String = "",
    val slot: Int = 0,
    val label: String = "",
    val icon: String = "zap",
    val color: String = "#A1A1AA",
    val action: DeckAction = DeckAction()
)

@Serializable
data class DeckProfile(
    val id: String = "default",
    val name: String = "Ana Konsol",
    val rows: Int = 3,
    val cols: Int = 4,
    val buttons: List<DeckButton> = emptyList()
)

@Serializable
data class DeckStore(
    val active_profile: String = "default",
    val profiles: Map<String, DeckProfile> = emptyMap()
)

@Serializable
data class CreateProfileRequest(
    val name: String,
    val rows: Int = 3,
    val cols: Int = 4
)

@Serializable
data class UpdateProfileRequest(
    val name: String? = null,
    val rows: Int? = null,
    val cols: Int? = null
)

@Serializable
data class MoveButtonRequest(
    val from_slot: Int,
    val to_slot: Int
)

@Serializable
data class UpsertButtonRequest(
    val id: String? = null,
    val slot: Int,
    val label: String,
    val icon: String = "zap",
    val color: String = "#A1A1AA",
    val action: DeckAction
)

@Serializable
data class ProfileMutationResponse(
    val profile: DeckProfile? = null,
    val store: DeckStore? = null
)

@Serializable
data class ButtonUpsertResponse(
    val button: DeckButton? = null,
    val profile: DeckProfile? = null,
    val store: DeckStore? = null
)
