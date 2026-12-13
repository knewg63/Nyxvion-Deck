package com.nyxvion.decks.core.storage

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.nyxvion.decks.core.config.NyxConfig
import com.nyxvion.decks.core.crypto.TokenCrypto
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.nyxDataStore: DataStore<Preferences> by preferencesDataStore(name = "nyxvion_decks_store")

data class StoredSession(
    val accessToken: String = "",
    val deviceId: String = "",
    val deviceName: String = "",
    val targetAgentId: String? = null,
    val agentHostname: String? = null
) {
    val hasToken: Boolean get() = accessToken.isNotBlank()
}

data class UserSettings(
    val touchpadSensitivity: Float = NyxConfig.DEFAULT_TOUCHPAD_SENSITIVITY,
    val touchpadAcceleration: Boolean = NyxConfig.DEFAULT_TOUCHPAD_ACCELERATION,
    val screenFps: Int = NyxConfig.DEFAULT_SCREEN_FPS,
    val screenQuality: Int = NyxConfig.DEFAULT_SCREEN_QUALITY,
    val screenMaxWidth: Int = NyxConfig.DEFAULT_SCREEN_MAX_WIDTH
)

class SessionStore(private val context: Context) {

    private object Keys {
        val ENC_TOKEN = stringPreferencesKey("enc_access_token")
        val DEVICE_ID = stringPreferencesKey("device_id")
        val DEVICE_NAME = stringPreferencesKey("device_name")
        val TARGET_AGENT_ID = stringPreferencesKey("target_agent_id")
        val AGENT_HOSTNAME = stringPreferencesKey("agent_hostname")
        val TP_SENSITIVITY = floatPreferencesKey("touchpad_sensitivity")
        val TP_ACCELERATION = booleanPreferencesKey("touchpad_acceleration")
        val SCREEN_FPS = intPreferencesKey("screen_fps")
        val SCREEN_QUALITY = intPreferencesKey("screen_quality")
        val SCREEN_MAX_WIDTH = intPreferencesKey("screen_max_width")
    }

    val sessionFlow: Flow<StoredSession> = context.nyxDataStore.data.map { prefs ->
        val enc = prefs[Keys.ENC_TOKEN].orEmpty()
        val token = if (enc.isNotBlank()) TokenCrypto.decrypt(enc).orEmpty() else ""
        StoredSession(
            accessToken = token,
            deviceId = prefs[Keys.DEVICE_ID].orEmpty(),
            deviceName = prefs[Keys.DEVICE_NAME].orEmpty(),
            targetAgentId = prefs[Keys.TARGET_AGENT_ID]?.takeIf { it.isNotBlank() },
            agentHostname = prefs[Keys.AGENT_HOSTNAME]?.takeIf { it.isNotBlank() }
        )
    }

    val settingsFlow: Flow<UserSettings> = context.nyxDataStore.data.map { prefs ->
        UserSettings(
            touchpadSensitivity = prefs[Keys.TP_SENSITIVITY] ?: NyxConfig.DEFAULT_TOUCHPAD_SENSITIVITY,
            touchpadAcceleration = prefs[Keys.TP_ACCELERATION] ?: NyxConfig.DEFAULT_TOUCHPAD_ACCELERATION,
            screenFps = prefs[Keys.SCREEN_FPS] ?: NyxConfig.DEFAULT_SCREEN_FPS,
            screenQuality = prefs[Keys.SCREEN_QUALITY] ?: NyxConfig.DEFAULT_SCREEN_QUALITY,
            screenMaxWidth = prefs[Keys.SCREEN_MAX_WIDTH] ?: NyxConfig.DEFAULT_SCREEN_MAX_WIDTH
        )
    }

    suspend fun getSession(): StoredSession = sessionFlow.first()

    suspend fun saveSession(
        accessToken: String,
        deviceId: String,
        deviceName: String,
        targetAgentId: String?,
        agentHostname: String?
    ) {
        val encrypted = TokenCrypto.encrypt(accessToken)
        context.nyxDataStore.edit { prefs ->
            prefs[Keys.ENC_TOKEN] = encrypted
            prefs[Keys.DEVICE_ID] = deviceId
            prefs[Keys.DEVICE_NAME] = deviceName
            if (!targetAgentId.isNullOrBlank()) {
                prefs[Keys.TARGET_AGENT_ID] = targetAgentId
            } else {
                prefs.remove(Keys.TARGET_AGENT_ID)
            }
            if (!agentHostname.isNullOrBlank()) {
                prefs[Keys.AGENT_HOSTNAME] = agentHostname
            } else {
                prefs.remove(Keys.AGENT_HOSTNAME)
            }
        }
    }

    suspend fun updateTargetAgent(targetAgentId: String?, agentHostname: String?) {
        context.nyxDataStore.edit { prefs ->
            if (!targetAgentId.isNullOrBlank()) {
                prefs[Keys.TARGET_AGENT_ID] = targetAgentId
            } else {
                prefs.remove(Keys.TARGET_AGENT_ID)
            }
            if (!agentHostname.isNullOrBlank()) {
                prefs[Keys.AGENT_HOSTNAME] = agentHostname
            } else {
                prefs.remove(Keys.AGENT_HOSTNAME)
            }
        }
    }

    suspend fun clearSession() {
        context.nyxDataStore.edit { prefs ->
            prefs.remove(Keys.ENC_TOKEN)
            prefs.remove(Keys.DEVICE_ID)
            prefs.remove(Keys.TARGET_AGENT_ID)
            prefs.remove(Keys.AGENT_HOSTNAME)
        }
    }

    suspend fun updateSettings(transform: (UserSettings) -> UserSettings) {
        context.nyxDataStore.edit { prefs ->
            val current = UserSettings(
                touchpadSensitivity = prefs[Keys.TP_SENSITIVITY] ?: NyxConfig.DEFAULT_TOUCHPAD_SENSITIVITY,
                touchpadAcceleration = prefs[Keys.TP_ACCELERATION] ?: NyxConfig.DEFAULT_TOUCHPAD_ACCELERATION,
                screenFps = prefs[Keys.SCREEN_FPS] ?: NyxConfig.DEFAULT_SCREEN_FPS,
                screenQuality = prefs[Keys.SCREEN_QUALITY] ?: NyxConfig.DEFAULT_SCREEN_QUALITY,
                screenMaxWidth = prefs[Keys.SCREEN_MAX_WIDTH] ?: NyxConfig.DEFAULT_SCREEN_MAX_WIDTH
            )
            val next = transform(current)
            prefs[Keys.TP_SENSITIVITY] = next.touchpadSensitivity.coerceIn(0.4f, 4.0f)
            prefs[Keys.TP_ACCELERATION] = next.touchpadAcceleration
            prefs[Keys.SCREEN_FPS] = next.screenFps.coerceIn(10, 60)
            prefs[Keys.SCREEN_QUALITY] = next.screenQuality.coerceIn(25, 92)
            prefs[Keys.SCREEN_MAX_WIDTH] = next.screenMaxWidth.coerceIn(480, 1920)
        }
    }
}
