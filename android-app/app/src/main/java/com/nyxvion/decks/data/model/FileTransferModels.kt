package com.nyxvion.decks.data.model

import kotlinx.serialization.Serializable

object FileTransferProtocol {
    const val MAX_TRANSFER_BYTES: Long = 64L * 1024L * 1024L // 64 MB
    const val CHUNK_RAW_BYTES: Int = 48 * 1024 // 48 KB raw -> ~64 KB Base64
}

@Serializable
data class FileOfferPayload(
    val transfer_id: String = "",
    val name: String = "dosya.bin",
    val size: Long = 0L,
    val total_chunks: Int = 0,
    val from: String? = null,
    val from_device_name: String? = null
)

@Serializable
data class FileChunkPayload(
    val transfer_id: String = "",
    val index: Int = 0,
    val data_b64: String = ""
)

@Serializable
data class FileCompletePayload(
    val transfer_id: String = "",
    val name: String = "",
    val size: Long = 0L
)

@Serializable
data class FileAckPayload(
    val transfer_id: String = "",
    val status: String = "completed",
    val name: String? = null,
    val message: String? = null
)

@Serializable
data class FileCancelPayload(
    val transfer_id: String = ""
)

enum class TransferDirection {
    SEND,
    RECEIVE
}

enum class TransferStatus {
    TRANSFERRING,
    COMPLETED,
    ERROR,
    CANCELED
}

data class FileTransferItem(
    val id: String,
    val name: String,
    val direction: TransferDirection,
    val sizeBytes: Long,
    val transferredBytes: Long,
    val percent: Int,
    val status: TransferStatus,
    val peer: String,
    val savedLocationLabel: String = "",
    val contentUriString: String? = null,
    val mimeType: String? = null,
    val errorMessage: String? = null
)
