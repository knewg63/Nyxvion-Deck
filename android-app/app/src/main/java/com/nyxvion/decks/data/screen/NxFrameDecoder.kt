package com.nyxvion.decks.data.screen

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

data class DecodedNxFrame(
    val bitmap: Bitmap,
    val frameId: Long,
    val width: Int,
    val height: Int,
    val fps: Int
)

/**
 * Low-latency single-frame-latest JPEG decoder using a double-buffered inBitmap pool
 * so 30-60 FPS screen frames avoid per-frame heap allocations and GC pauses.
 */
class NxFrameDecoder(
    private val onFrameDecoded: (DecodedNxFrame) -> Unit
) {
    private val executor = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "nx-frame-decoder").apply {
            priority = Thread.MAX_PRIORITY - 1
            isDaemon = true
        }
    }

    private val pendingPacket = AtomicReference<ByteArray?>(null)
    private val scheduled = AtomicBoolean(false)
    private val released = AtomicBoolean(false)

    // Double buffer: index 0 and 1 swap between front (UI Canvas) and back (decode target)
    private val pool = arrayOfNulls<Bitmap>(2)
    private var backIndex = 0

    private var fpsWindowStartMs = System.currentTimeMillis()
    private var fpsCounter = 0
    private var currentFps = 0

    fun submit(packet: ByteArray) {
        if (released.get()) return
        pendingPacket.set(packet)
        if (scheduled.compareAndSet(false, true)) {
            executor.execute(::drainLoop)
        }
    }

    private fun drainLoop() {
        try {
            while (!released.get()) {
                val packet = pendingPacket.getAndSet(null)
                if (packet == null) {
                    scheduled.set(false)
                    if (pendingPacket.get() != null && scheduled.compareAndSet(false, true)) {
                        continue
                    }
                    break
                }
                decodeAndPublish(packet)
            }
        } catch (_: Throwable) {
            scheduled.set(false)
        }
    }

    private fun decodeAndPublish(packet: ByteArray) {
        val header = NxFramePacket.parseHeader(packet) ?: return
        val options = BitmapFactory.Options().apply {
            inPreferredConfig = Bitmap.Config.RGB_565
            inMutable = true
        }

        val candidate = pool[backIndex]
        if (candidate != null &&
            !candidate.isRecycled &&
            candidate.isMutable &&
            candidate.width == header.width &&
            candidate.height == header.height &&
            candidate.config == Bitmap.Config.RGB_565
        ) {
            options.inBitmap = candidate
        }

        var decoded: Bitmap? = try {
            BitmapFactory.decodeByteArray(packet, header.jpegOffset, header.jpegLength, options)
        } catch (_: IllegalArgumentException) {
            // Dimension or format mismatch for inBitmap reuse; fallback to fresh decode
            options.inBitmap = null
            try {
                BitmapFactory.decodeByteArray(packet, header.jpegOffset, header.jpegLength, options)
            } catch (_: Throwable) {
                null
            }
        } catch (_: Throwable) {
            null
        }

        if (decoded == null) return

        // Replace back slot if a new bitmap was allocated
        if (pool[backIndex] !== decoded) {
            pool[backIndex]?.let { old ->
                if (!old.isRecycled) old.recycle()
            }
            pool[backIndex] = decoded
        }
        backIndex = 1 - backIndex

        val now = System.currentTimeMillis()
        fpsCounter++
        val elapsed = now - fpsWindowStartMs
        if (elapsed >= 1000L) {
            currentFps = ((fpsCounter * 1000L) / elapsed.coerceAtLeast(1L)).toInt()
            fpsCounter = 0
            fpsWindowStartMs = now
        }

        onFrameDecoded(
            DecodedNxFrame(
                bitmap = decoded,
                frameId = header.frameId,
                width = decoded.width,
                height = decoded.height,
                fps = currentFps
            )
        )
    }

    fun release() {
        if (!released.compareAndSet(false, true)) return
        pendingPacket.set(null)
        executor.execute {
            for (i in pool.indices) {
                pool[i]?.let { bmp ->
                    if (!bmp.isRecycled) bmp.recycle()
                }
                pool[i] = null
            }
        }
        executor.shutdown()
    }
}
