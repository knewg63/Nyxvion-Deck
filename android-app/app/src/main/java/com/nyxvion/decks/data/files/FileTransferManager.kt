package com.nyxvion.decks.data.files

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import com.nyxvion.decks.data.model.FileAckPayload
import com.nyxvion.decks.data.model.FileCancelPayload
import com.nyxvion.decks.data.model.FileChunkPayload
import com.nyxvion.decks.data.model.FileCompletePayload
import com.nyxvion.decks.data.model.FileOfferPayload
import com.nyxvion.decks.data.model.FileTransferItem
import com.nyxvion.decks.data.model.FileTransferProtocol
import com.nyxvion.decks.data.model.TransferDirection
import com.nyxvion.decks.data.model.TransferStatus
import com.nyxvion.decks.data.network.ControlSocketClient
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.OutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

private class IncomingSession(
    val transferId: String,
    val fileName: String,
    val expectedSize: Long,
    val partFile: File,
    val outStream: OutputStream,
    var receivedBytes: Long = 0L,
    var lastReportedPercent: Int = -1
)

private data class SavedFileResult(
    val uriString: String,
    val locationLabel: String,
    val mimeType: String
)

class FileTransferManager(
    private val context: Context,
    private val controlWs: ControlSocketClient
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val _transfers = MutableStateFlow<List<FileTransferItem>>(emptyList())
    val transfers: StateFlow<List<FileTransferItem>> = _transfers.asStateFlow()

    private val incomingLock = Any()
    private val incomingSessions = HashMap<String, IncomingSession>()
    private val outgoingJobs = ConcurrentHashMap<String, Job>()

    private val cacheRxDir: File by lazy {
        File(context.cacheDir, "nyxvion_rx").apply { mkdirs() }
    }

    fun sendUri(uri: Uri, peerName: String, onError: (String) -> Unit, onCompleteHaptic: () -> Unit) {
        scope.launch {
            val meta = resolveUriMeta(uri)
            if (meta == null) {
                onError("Seçilen dosya okunamadı.")
                return@launch
            }
            val (rawName, sizeBytes) = meta
            val cleanName = FileTransferSanitizer.sanitizeFileName(rawName)
            if (sizeBytes > FileTransferProtocol.MAX_TRANSFER_BYTES) {
                onError("Dosya boyutu 64 MB sınırını aşıyor ($cleanName).")
                return@launch
            }

            val tid = "mob_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(6)}"
            val totalChunks = FileTransferSanitizer.calculateTotalChunks(sizeBytes)
            val mime = guessMimeType(cleanName)

            upsertItem(
                FileTransferItem(
                    id = tid,
                    name = cleanName,
                    direction = TransferDirection.SEND,
                    sizeBytes = sizeBytes,
                    transferredBytes = 0L,
                    percent = 0,
                    status = TransferStatus.TRANSFERRING,
                    peer = peerName,
                    contentUriString = uri.toString(),
                    mimeType = mime
                )
            )

            val job = scope.launch {
                try {
                    if (!controlWs.sendFileOffer(tid, cleanName, sizeBytes, totalChunks)) {
                        throw IllegalStateException("Sunucu WebSocket bağlantısı yok.")
                    }

                    val input = context.contentResolver.openInputStream(uri)
                        ?: throw IllegalStateException("Dosya açılamadı.")

                    var sentBytes = 0L
                    var chunkIdx = 0
                    var lastReportedPct = -1
                    input.use { stream ->
                        val buffer = ByteArray(FileTransferProtocol.CHUNK_RAW_BYTES)
                        while (isActive) {
                            val read = readFullOrEof(stream, buffer)
                            if (read <= 0) break

                            sentBytes += read.toLong()
                            if (sentBytes > FileTransferProtocol.MAX_TRANSFER_BYTES) {
                                controlWs.sendFileCancel(tid)
                                throw IllegalStateException("Dosya boyutu 64 MB sınırını aşıyor.")
                            }

                            // Backpressure guard so OkHttp WS queue never overflows on 64 MB files
                            while (isActive && controlWs.queuedSizeBytes() > 4L * 1024L * 1024L) {
                                delay(10L)
                            }

                            val b64 = Base64.encodeToString(buffer, 0, read, Base64.NO_WRAP)
                            if (!controlWs.sendFileChunk(tid, chunkIdx, b64)) {
                                throw IllegalStateException("Bağlantı koptu.")
                            }
                            chunkIdx++

                            val pct = if (sizeBytes > 0L) {
                                ((sentBytes * 100L) / sizeBytes).toInt().coerceIn(0, 100)
                            } else {
                                100
                            }
                            if (pct >= lastReportedPct + 3 || pct == 100) {
                                lastReportedPct = pct
                                updateProgress(tid, sentBytes, sizeBytes.coerceAtLeast(sentBytes))
                            }
                            delay(3L)
                        }
                    }

                    val finalSize = if (sizeBytes > 0L) sizeBytes else sentBytes
                    if (!controlWs.sendFileComplete(tid, cleanName, finalSize)) {
                        throw IllegalStateException("Tamamlama paketi gönderilemedi.")
                    }
                    updateItem(tid) {
                        it.copy(
                            sizeBytes = finalSize,
                            transferredBytes = finalSize,
                            percent = 100,
                            status = TransferStatus.COMPLETED
                        )
                    }
                    onCompleteHaptic()
                } catch (_: CancellationException) {
                    controlWs.sendFileCancel(tid)
                    updateItem(tid) {
                        it.copy(status = TransferStatus.CANCELED, errorMessage = "İptal edildi")
                    }
                } catch (t: Throwable) {
                    val msg = t.message ?: "Dosya gönderilemedi."
                    updateItem(tid) {
                        it.copy(status = TransferStatus.ERROR, errorMessage = msg)
                    }
                    onError(msg)
                } finally {
                    outgoingJobs.remove(tid)
                }
            }
            outgoingJobs[tid] = job
        }
    }

    fun cancelOutgoing(transferId: String) {
        outgoingJobs[transferId]?.cancel()
    }

    fun handleIncomingOffer(offer: FileOfferPayload, defaultPeer: String) {
        val tid = offer.transfer_id.trim()
        if (tid.isEmpty()) return
        val cleanName = FileTransferSanitizer.sanitizeFileName(offer.name)
        val peer = offer.from_device_name?.takeIf { it.isNotBlank() } ?: defaultPeer

        if (offer.size < 0L || offer.size > FileTransferProtocol.MAX_TRANSFER_BYTES) {
            val err = "Dosya boyutu 64 MB sınırını aşıyor."
            upsertItem(
                FileTransferItem(
                    id = tid,
                    name = cleanName,
                    direction = TransferDirection.RECEIVE,
                    sizeBytes = offer.size.coerceAtLeast(0L),
                    transferredBytes = 0L,
                    percent = 0,
                    status = TransferStatus.ERROR,
                    peer = peer,
                    errorMessage = err
                )
            )
            controlWs.sendFileAck(tid, "error", cleanName, err)
            return
        }

        scope.launch {
            try {
                val safeTid = tid.filter { it.isLetterOrDigit() || it == '_' || it == '-' }.take(48)
                    .ifEmpty { "rx" }
                val partFile = File(cacheRxDir, ".nyx_${safeTid}.part")
                if (partFile.exists()) partFile.delete()
                val outStream = BufferedOutputStream(FileOutputStream(partFile), 64 * 1024)

                synchronized(incomingLock) {
                    incomingSessions.remove(tid)?.let { old ->
                        runCatching { old.outStream.close() }
                        old.partFile.delete()
                    }
                    incomingSessions[tid] = IncomingSession(
                        transferId = tid,
                        fileName = cleanName,
                        expectedSize = offer.size,
                        partFile = partFile,
                        outStream = outStream
                    )
                }

                upsertItem(
                    FileTransferItem(
                        id = tid,
                        name = cleanName,
                        direction = TransferDirection.RECEIVE,
                        sizeBytes = offer.size,
                        transferredBytes = 0L,
                        percent = 0,
                        status = TransferStatus.TRANSFERRING,
                        peer = peer,
                        mimeType = guessMimeType(cleanName)
                    )
                )
            } catch (t: Throwable) {
                val err = t.message ?: "Geçici dosya oluşturulamadı."
                upsertItem(
                    FileTransferItem(
                        id = tid,
                        name = cleanName,
                        direction = TransferDirection.RECEIVE,
                        sizeBytes = offer.size,
                        transferredBytes = 0L,
                        percent = 0,
                        status = TransferStatus.ERROR,
                        peer = peer,
                        errorMessage = err
                    )
                )
                controlWs.sendFileAck(tid, "error", cleanName, err)
            }
        }
    }

    fun handleIncomingChunk(chunk: FileChunkPayload) {
        val tid = chunk.transfer_id.trim()
        if (tid.isEmpty()) return
        scope.launch {
            var errorMsg: String? = null
            var updatedBytes = 0L
            var expectedBytes = 0L
            var shouldNotifyProgress = false

            synchronized(incomingLock) {
                val session = incomingSessions[tid] ?: return@launch
                try {
                    val decoded = Base64.decode(chunk.data_b64.trim(), Base64.DEFAULT)
                    val nextTotal = session.receivedBytes + decoded.size.toLong()
                    if (nextTotal > FileTransferProtocol.MAX_TRANSFER_BYTES) {
                        throw IllegalStateException("64 MB dosya sınırı aşıldı.")
                    }
                    session.outStream.write(decoded)
                    session.receivedBytes = nextTotal
                    updatedBytes = nextTotal
                    expectedBytes = session.expectedSize
                    val pct = if (expectedBytes > 0L) {
                        ((nextTotal * 100L) / expectedBytes).toInt().coerceIn(0, 100)
                    } else 100
                    if (pct >= session.lastReportedPercent + 3 || pct == 100) {
                        session.lastReportedPercent = pct
                        shouldNotifyProgress = true
                    }
                } catch (t: Throwable) {
                    incomingSessions.remove(tid)
                    runCatching { session.outStream.close() }
                    session.partFile.delete()
                    errorMsg = t.message ?: "Parça yazma hatası."
                }
            }

            if (errorMsg != null) {
                updateItem(tid) {
                    it.copy(status = TransferStatus.ERROR, errorMessage = errorMsg)
                }
                controlWs.sendFileAck(tid, "error", message = errorMsg)
            } else if (shouldNotifyProgress) {
                updateProgress(tid, updatedBytes, expectedBytes)
            }
        }
    }

    fun handleIncomingComplete(complete: FileCompletePayload, onComplete: (String) -> Unit) {
        val tid = complete.transfer_id.trim()
        if (tid.isEmpty()) return
        scope.launch {
            val session = synchronized(incomingLock) {
                incomingSessions.remove(tid)
            } ?: return@launch

            try {
                withContext(Dispatchers.IO) {
                    session.outStream.flush()
                    session.outStream.close()
                }
                val saved = saveToDownloads(session.partFile, session.fileName)
                session.partFile.delete()

                val finalSize = session.receivedBytes.coerceAtLeast(complete.size)
                updateItem(tid) {
                    it.copy(
                        sizeBytes = finalSize,
                        transferredBytes = finalSize,
                        percent = 100,
                        status = TransferStatus.COMPLETED,
                        savedLocationLabel = saved.locationLabel,
                        contentUriString = saved.uriString,
                        mimeType = saved.mimeType
                    )
                }
                controlWs.sendFileAck(tid, "completed", session.fileName)
                onComplete("Dosya indirildi: ${session.fileName}")
            } catch (t: Throwable) {
                runCatching { session.outStream.close() }
                session.partFile.delete()
                val err = t.message ?: "Dosya kaydedilemedi."
                updateItem(tid) {
                    it.copy(status = TransferStatus.ERROR, errorMessage = err)
                }
                controlWs.sendFileAck(tid, "error", session.fileName, err)
            }
        }
    }

    fun handleIncomingCancel(cancel: FileCancelPayload) {
        val tid = cancel.transfer_id.trim()
        if (tid.isEmpty()) return
        outgoingJobs[tid]?.cancel()
        synchronized(incomingLock) {
            incomingSessions.remove(tid)?.let { session ->
                runCatching { session.outStream.close() }
                session.partFile.delete()
            }
        }
        updateItem(tid) {
            it.copy(status = TransferStatus.CANCELED, errorMessage = "İptal edildi")
        }
    }

    fun handleIncomingAck(ack: FileAckPayload, onFeedback: (String, Boolean) -> Unit) {
        val tid = ack.transfer_id.trim()
        if (tid.isEmpty()) return
        when (ack.status.lowercase()) {
            "completed" -> {
                updateItem(tid) {
                    it.copy(
                        transferredBytes = it.sizeBytes,
                        percent = 100,
                        status = TransferStatus.COMPLETED
                    )
                }
                onFeedback("PC dosyayı aldı: ${ack.name ?: "Tamamlandı"}", true)
            }
            "error" -> {
                outgoingJobs[tid]?.cancel()
                val msg = ack.message ?: "PC dosya aktarımını reddetti."
                updateItem(tid) {
                    it.copy(status = TransferStatus.ERROR, errorMessage = msg)
                }
                onFeedback(msg, false)
            }
            "canceled" -> {
                outgoingJobs[tid]?.cancel()
                updateItem(tid) {
                    it.copy(status = TransferStatus.CANCELED, errorMessage = "İptal edildi")
                }
            }
        }
    }

    fun clearFinished() {
        _transfers.update { list ->
            list.filter { it.status == TransferStatus.TRANSFERRING }
        }
    }

    private fun saveToDownloads(partFile: File, cleanName: String): SavedFileResult {
        val mime = guessMimeType(cleanName)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = context.contentResolver
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, cleanName)
                put(MediaStore.Downloads.MIME_TYPE, mime)
                put(
                    MediaStore.Downloads.RELATIVE_PATH,
                    "${Environment.DIRECTORY_DOWNLOADS}/Nyxvion Decks"
                )
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("MediaStore Downloads kaydı açılamadı.")
            try {
                resolver.openOutputStream(uri)?.use { out ->
                    FileInputStream(partFile).use { input ->
                        input.copyTo(out, 64 * 1024)
                    }
                } ?: throw IllegalStateException("MediaStore çıkış akışı açılamadı.")
                val doneValues = ContentValues().apply {
                    put(MediaStore.Downloads.IS_PENDING, 0)
                }
                resolver.update(uri, doneValues, null, null)
                return SavedFileResult(
                    uriString = uri.toString(),
                    locationLabel = "İndirilenler / Nyxvion Decks",
                    mimeType = mime
                )
            } catch (t: Throwable) {
                runCatching { resolver.delete(uri, null, null) }
                throw t
            }
        } else {
            @Suppress("DEPRECATION")
            val publicDownloads = File(
                Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                "Nyxvion Decks"
            )
            val targetDir = if (publicDownloads.exists() || publicDownloads.mkdirs()) {
                publicDownloads
            } else {
                File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "Nyxvion Decks")
                    .apply { mkdirs() }
            }
            val destFile = uniqueTargetFile(targetDir, cleanName)
            FileInputStream(partFile).use { input ->
                FileOutputStream(destFile).use { out ->
                    input.copyTo(out, 64 * 1024)
                }
            }
            val contentUri = FileProvider.getUriForFile(
                context,
                "${context.packageName}.fileprovider",
                destFile
            )
            return SavedFileResult(
                uriString = contentUri.toString(),
                locationLabel = "İndirilenler / Nyxvion Decks",
                mimeType = mime
            )
        }
    }

    private fun uniqueTargetFile(dir: File, cleanName: String): File {
        val candidate = File(dir, cleanName)
        if (!candidate.exists()) return candidate
        val dotIdx = cleanName.lastIndexOf('.')
        val stem = if (dotIdx > 0) cleanName.substring(0, dotIdx) else cleanName
        val ext = if (dotIdx > 0) cleanName.substring(dotIdx) else ""
        for (i in 1..999) {
            val next = File(dir, "$stem ($i)$ext")
            if (!next.exists()) return next
        }
        return File(dir, "${stem}_${System.currentTimeMillis()}$ext")
    }

    private fun resolveUriMeta(uri: Uri): Pair<String, Long>? {
        return try {
            var name = uri.lastPathSegment ?: "dosya.bin"
            var size = -1L
            context.contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
                null,
                null,
                null
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (nameIdx >= 0 && !cursor.isNull(nameIdx)) {
                        name = cursor.getString(nameIdx)
                    }
                    if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                        size = cursor.getLong(sizeIdx)
                    }
                }
            }
            if (size < 0L) {
                context.contentResolver.openAssetFileDescriptor(uri, "r")?.use { afd ->
                    if (afd.length >= 0L) size = afd.length
                }
            }
            name to size.coerceAtLeast(0L)
        } catch (_: Throwable) {
            null
        }
    }

    private fun readFullOrEof(stream: java.io.InputStream, buffer: ByteArray): Int {
        var total = 0
        while (total < buffer.size) {
            val n = stream.read(buffer, total, buffer.size - total)
            if (n < 0) break
            total += n
        }
        return total
    }

    private fun guessMimeType(fileName: String): String {
        val ext = fileName.substringAfterLast('.', "").lowercase()
        if (ext.isEmpty()) return "application/octet-stream"
        return MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
    }

    private fun upsertItem(item: FileTransferItem) {
        _transfers.update { list ->
            val mutable = list.filterNot { it.id == item.id }.toMutableList()
            mutable.add(0, item)
            if (mutable.size > 40) mutable.subList(0, 40) else mutable
        }
    }

    private fun updateProgress(id: String, transferred: Long, totalSize: Long) {
        val pct = if (totalSize <= 0L) 100 else ((transferred * 100L) / totalSize).toInt().coerceIn(0, 100)
        updateItem(id) {
            it.copy(
                transferredBytes = transferred,
                sizeBytes = totalSize,
                percent = pct
            )
        }
    }

    private fun updateItem(id: String, transform: (FileTransferItem) -> FileTransferItem) {
        _transfers.update { list ->
            list.map { if (it.id == id) transform(it) else it }
        }
    }

    fun release() {
        outgoingJobs.values.forEach { it.cancel() }
        outgoingJobs.clear()
        synchronized(incomingLock) {
            incomingSessions.values.forEach { session ->
                runCatching { session.outStream.close() }
                session.partFile.delete()
            }
            incomingSessions.clear()
        }
    }
}
