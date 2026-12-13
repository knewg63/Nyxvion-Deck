package com.nyxvion.decks.core.util

import java.net.URLDecoder
import java.nio.charset.StandardCharsets

sealed interface ParsedPairInput {
    data class PairToken(val token: String) : ParsedPairInput
    data class Pin(val pin: String) : ParsedPairInput
}

object PairingUriParser {
    private val PIN_REGEX = Regex("^\\d{6}$")
    private val RAW_TOKEN_REGEX = Regex("^[A-Za-z0-9_-]{16,128}$")

    fun parse(raw: String): ParsedPairInput? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null

        if (PIN_REGEX.matches(trimmed)) {
            return ParsedPairInput.Pin(trimmed)
        }

        val queryIdx = trimmed.indexOf('?')
        if (queryIdx >= 0) {
            val queryPart = trimmed.substring(queryIdx + 1).substringBefore('#')
            for (pair in queryPart.split('&')) {
                val eqIdx = pair.indexOf('=')
                if (eqIdx <= 0) continue
                val key = decodeUtf8(pair.substring(0, eqIdx)).trim()
                val value = decodeUtf8(pair.substring(eqIdx + 1)).trim()
                if (key == "pair" && value.isNotEmpty()) {
                    return ParsedPairInput.PairToken(value)
                }
                if (key == "pin" && PIN_REGEX.matches(value)) {
                    return ParsedPairInput.Pin(value)
                }
            }
        }

        if (RAW_TOKEN_REGEX.matches(trimmed)) {
            return ParsedPairInput.PairToken(trimmed)
        }

        return null
    }

    private fun decodeUtf8(value: String): String {
        return try {
            URLDecoder.decode(value, StandardCharsets.UTF_8.name())
        } catch (_: Throwable) {
            value
        }
    }
}
