package com.nyxvion.decks.data.network

import com.nyxvion.decks.core.config.NyxConfig
import com.nyxvion.decks.data.model.ApiErrorBody
import com.nyxvion.decks.data.model.ButtonUpsertResponse
import com.nyxvion.decks.data.model.CreateProfileRequest
import com.nyxvion.decks.data.model.DeckStore
import com.nyxvion.decks.data.model.DevicesResponse
import com.nyxvion.decks.data.model.MonitorsResponse
import com.nyxvion.decks.data.model.MoveButtonRequest
import com.nyxvion.decks.data.model.PairPcRequest
import com.nyxvion.decks.data.model.PairPcResponse
import com.nyxvion.decks.data.model.PairRequest
import com.nyxvion.decks.data.model.PairResponse
import com.nyxvion.decks.data.model.ProfileMutationResponse
import com.nyxvion.decks.data.model.RevokeDeviceResponse
import com.nyxvion.decks.data.model.UpdateProfileRequest
import com.nyxvion.decks.data.model.UpsertButtonRequest
import com.nyxvion.decks.data.model.VerifyResponse
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

class ApiHttpException(val statusCode: Int, override val message: String) : IOException(message)

class NyxApiClient(
    val okHttpClient: OkHttpClient = defaultOkHttpClient(),
    private val baseUrl: String = NyxConfig.BASE_HTTP_URL
) {
    companion object {
        private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()

        fun defaultOkHttpClient(): OkHttpClient {
            return OkHttpClient.Builder()
                .connectTimeout(10, TimeUnit.SECONDS)
                .readTimeout(15, TimeUnit.SECONDS)
                .writeTimeout(15, TimeUnit.SECONDS)
                .retryOnConnectionFailure(true)
                .build()
        }
    }

    suspend fun pair(pin: String? = null, pairToken: String? = null, deviceName: String): Result<PairResponse> {
        val body = NyxJson.encodeToString(
            PairRequest(
                pin = pin?.trim()?.takeIf { it.isNotEmpty() },
                pair_token = pairToken?.trim()?.takeIf { it.isNotEmpty() },
                device_name = deviceName.ifBlank { "Android Console" }
            )
        )
        return postJson("/api/auth/pair", body, token = null)
    }

    suspend fun verify(token: String): Result<VerifyResponse> {
        return getJson("/api/auth/verify", token)
    }

    suspend fun pairPc(token: String, pin: String? = null, pairToken: String? = null): Result<PairPcResponse> {
        val body = NyxJson.encodeToString(
            PairPcRequest(
                pin = pin?.trim()?.takeIf { it.isNotEmpty() },
                pair_token = pairToken?.trim()?.takeIf { it.isNotEmpty() }
            )
        )
        return postJson("/api/auth/pair-pc", body, token = token)
    }

    suspend fun getDevices(token: String): Result<DevicesResponse> {
        return getJson("/api/auth/devices", token)
    }

    suspend fun revokeDevice(token: String, deviceId: String): Result<RevokeDeviceResponse> {
        return deleteJson("/api/auth/devices/$deviceId", token)
    }

    suspend fun getMonitors(token: String): Result<MonitorsResponse> {
        return getJson("/api/screen/monitors", token)
    }

    suspend fun getDeckProfiles(token: String): Result<DeckStore> {
        return getJson("/api/deck/profiles", token)
    }

    suspend fun createDeckProfile(token: String, name: String, rows: Int, cols: Int): Result<ProfileMutationResponse> {
        val body = NyxJson.encodeToString(CreateProfileRequest(name = name, rows = rows, cols = cols))
        return postJson("/api/deck/profiles", body, token)
    }

    suspend fun activateDeckProfile(token: String, profileId: String): Result<DeckStore> {
        return postJson("/api/deck/profiles/$profileId/activate", "{}", token)
    }

    suspend fun updateDeckProfile(
        token: String,
        profileId: String,
        name: String? = null,
        rows: Int? = null,
        cols: Int? = null
    ): Result<ProfileMutationResponse> {
        val body = NyxJson.encodeToString(UpdateProfileRequest(name = name, rows = rows, cols = cols))
        return putJson("/api/deck/profiles/$profileId", body, token)
    }

    suspend fun deleteDeckProfile(token: String, profileId: String): Result<DeckStore> {
        return deleteJson("/api/deck/profiles/$profileId", token)
    }

    suspend fun moveDeckButton(
        token: String,
        profileId: String,
        fromSlot: Int,
        toSlot: Int
    ): Result<ProfileMutationResponse> {
        val body = NyxJson.encodeToString(MoveButtonRequest(from_slot = fromSlot, to_slot = toSlot))
        return postJson("/api/deck/profiles/$profileId/move", body, token)
    }

    suspend fun upsertDeckButton(
        token: String,
        profileId: String,
        request: UpsertButtonRequest
    ): Result<ButtonUpsertResponse> {
        val body = NyxJson.encodeToString(request)
        return putJson("/api/deck/profiles/$profileId/buttons", body, token)
    }

    suspend fun deleteDeckButton(
        token: String,
        profileId: String,
        buttonId: String
    ): Result<ProfileMutationResponse> {
        return deleteJson("/api/deck/profiles/$profileId/buttons/$buttonId", token)
    }

    private suspend inline fun <reified T> getJson(path: String, token: String?): Result<T> {
        val req = Request.Builder()
            .url("$baseUrl$path")
            .get()
            .applyAuth(token)
            .build()
        return executeAndDecode(req)
    }

    private suspend inline fun <reified T> postJson(path: String, jsonBody: String, token: String?): Result<T> {
        val req = Request.Builder()
            .url("$baseUrl$path")
            .post(jsonBody.toRequestBody(JSON_MEDIA))
            .applyAuth(token)
            .build()
        return executeAndDecode(req)
    }

    private suspend inline fun <reified T> putJson(path: String, jsonBody: String, token: String?): Result<T> {
        val req = Request.Builder()
            .url("$baseUrl$path")
            .put(jsonBody.toRequestBody(JSON_MEDIA))
            .applyAuth(token)
            .build()
        return executeAndDecode(req)
    }

    private suspend inline fun <reified T> deleteJson(path: String, token: String?): Result<T> {
        val req = Request.Builder()
            .url("$baseUrl$path")
            .delete()
            .applyAuth(token)
            .build()
        return executeAndDecode(req)
    }

    private fun Request.Builder.applyAuth(token: String?): Request.Builder {
        header("Accept", "application/json")
        if (!token.isNullOrBlank()) {
            header("Authorization", "Bearer $token")
        }
        return this
    }

    private suspend inline fun <reified T> executeAndDecode(request: Request): Result<T> =
        withContext(Dispatchers.IO) {
            try {
                okHttpClient.newCall(request).execute().use { resp ->
                    val raw = resp.body?.string().orEmpty()
                    if (!resp.isSuccessful) {
                        val detail = parseErrorDetail(raw)
                            ?: "Sunucu hatası (${resp.code})"
                        return@withContext Result.failure(ApiHttpException(resp.code, detail))
                    }
                    val decoded = NyxJson.decodeFromString<T>(raw)
                    Result.success(decoded)
                }
            } catch (t: Throwable) {
                Result.failure(t)
            }
        }

    private fun parseErrorDetail(raw: String): String? {
        if (raw.isBlank()) return null
        return try {
            val err = NyxJson.decodeFromString<ApiErrorBody>(raw)
            err.detail?.takeIf { it.isNotBlank() } ?: err.message?.takeIf { it.isNotBlank() }
        } catch (_: Throwable) {
            null
        }
    }
}
