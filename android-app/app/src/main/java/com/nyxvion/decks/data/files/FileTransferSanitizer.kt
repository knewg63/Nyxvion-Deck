package com.nyxvion.decks.data.files

import com.nyxvion.decks.data.model.FileTransferProtocol
import kotlin.math.max

object FileTransferSanitizer {
    private val FORBIDDEN_CHARS = setOf('<', '>', ':', '"', '/', '\\', '|', '?', '*')

    fun sanitizeFileName(raw: String): String {
        val base = raw
            .substringAfterLast('/')
            .substringAfterLast('\\')
            .trim()
            .trim('.')
        val cleaned = buildString(base.length) {
            for (ch in base) {
                if (ch.code < 0x20 || ch in FORBIDDEN_CHARS) {
                    append('_')
                } else {
                    append(ch)
                }
            }
        }.trim()
        return if (cleaned.isEmpty()) "dosya.bin" else cleaned.take(160)
    }

    fun calculateTotalChunks(sizeBytes: Long): Int {
        if (sizeBytes <= 0L) return 0
        val chunk = FileTransferProtocol.CHUNK_RAW_BYTES.toLong()
        return ((sizeBytes + chunk - 1L) / chunk).toInt().coerceAtLeast(1)
    }

    fun formatBytes(bytes: Long): String {
        val b = max(0L, bytes)
        return when {
            b < 1024L -> "$b B"
            b < 1024L * 1024L -> String.format("%.1f KB", b / 1024.0)
            else -> String.format("%.2f MB", b / (1024.0 * 1024.0))
        }
    }
}
