package com.nyxvion.decks.ui.screens

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.os.Build
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.SurfaceHolder
import android.view.SurfaceView
import com.nyxvion.decks.data.screen.DecodedNxFrame
import kotlin.math.min

/**
 * Low-latency hardware-accelerated SurfaceView rendering decoded NX JPEG bitmaps
 * with exact aspect-fit coordinate mapping for normalized 0.0..1.0 touch control.
 */
@SuppressLint("ViewConstructor")
class NxScreenSurfaceView(
    context: Context,
    private val onTouchTap: (x: Float, y: Float, button: String, count: Int) -> Unit,
    private val onTouchDown: (x: Float, y: Float) -> Unit,
    private val onTouchMove: (x: Float, y: Float) -> Unit,
    private val onTouchUp: (x: Float, y: Float) -> Unit
) : SurfaceView(context), SurfaceHolder.Callback {

    var touchControlEnabled: Boolean = true

    private val surfaceLock = Any()
    private var surfaceReady = false
    private var latestBitmap: Bitmap? = null
    private val srcRect = Rect()
    private val contentRect = RectF()
    private val drawPaint = Paint(Paint.FILTER_BITMAP_FLAG)

    private var isDragging = false
    private var lastMoveEmitMs = 0L

    private val gestureDetector = GestureDetector(
        context,
        object : GestureDetector.SimpleOnGestureListener() {
            override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
                if (!touchControlEnabled) return false
                val norm = mapToNormalized(e.x, e.y) ?: return false
                onTouchTap(norm.first, norm.second, "left", 1)
                return true
            }

            override fun onDoubleTap(e: MotionEvent): Boolean {
                if (!touchControlEnabled) return false
                val norm = mapToNormalized(e.x, e.y) ?: return false
                onTouchTap(norm.first, norm.second, "left", 2)
                return true
            }

            override fun onLongPress(e: MotionEvent) {
                if (!touchControlEnabled) return
                val norm = mapToNormalized(e.x, e.y) ?: return
                onTouchTap(norm.first, norm.second, "right", 1)
            }

            override fun onScroll(
                e1: MotionEvent?,
                e2: MotionEvent,
                distanceX: Float,
                distanceY: Float
            ): Boolean {
                if (!touchControlEnabled) return false
                val startEv = e1 ?: e2
                if (!isDragging) {
                    val startNorm = mapToNormalized(startEv.x, startEv.y) ?: return false
                    isDragging = true
                    onTouchDown(startNorm.first, startNorm.second)
                }
                val now = System.currentTimeMillis()
                if (now - lastMoveEmitMs >= 16L) {
                    lastMoveEmitMs = now
                    val curNorm = mapToNormalized(e2.x, e2.y) ?: return true
                    onTouchMove(curNorm.first, curNorm.second)
                }
                return true
            }
        }
    )

    init {
        holder.addCallback(this)
        isFocusable = true
    }

    fun renderFrame(frame: DecodedNxFrame) {
        synchronized(surfaceLock) {
            latestBitmap = frame.bitmap
            if (!surfaceReady) return
            drawCurrentFrameLocked()
        }
    }

    private fun drawCurrentFrameLocked() {
        val bmp = latestBitmap
        val holder = this.holder
        if (!surfaceReady) return

        val canvas = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                holder.lockHardwareCanvas()
            } else {
                holder.lockCanvas()
            }
        } catch (_: Throwable) {
            try {
                holder.lockCanvas()
            } catch (_: Throwable) {
                null
            }
        } ?: return

        try {
            val vw = canvas.width.toFloat()
            val vh = canvas.height.toFloat()
            canvas.drawColor(Color.rgb(9, 9, 11))

            if (bmp != null && !bmp.isRecycled && bmp.width > 0 && bmp.height > 0 && vw > 0f && vh > 0f) {
                val scale = min(vw / bmp.width.toFloat(), vh / bmp.height.toFloat())
                val drawW = bmp.width * scale
                val drawH = bmp.height * scale
                val left = (vw - drawW) * 0.5f
                val top = (vh - drawH) * 0.5f
                contentRect.set(left, top, left + drawW, top + drawH)
                srcRect.set(0, 0, bmp.width, bmp.height)
                canvas.drawBitmap(bmp, srcRect, contentRect, drawPaint)
            }
        } finally {
            try {
                holder.unlockCanvasAndPost(canvas)
            } catch (_: Throwable) {
                // Ignore if surface was torn down concurrently
            }
        }
    }

    private fun mapToNormalized(px: Float, py: Float): Pair<Float, Float>? {
        val w = contentRect.width()
        val h = contentRect.height()
        if (w <= 1f || h <= 1f) return null
        if (!contentRect.contains(px, py)) return null
        val nx = ((px - contentRect.left) / w).coerceIn(0f, 1f)
        val ny = ((py - contentRect.top) / h).coerceIn(0f, 1f)
        return nx to ny
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (!touchControlEnabled) return super.onTouchEvent(event)
        val handled = gestureDetector.onTouchEvent(event)
        if ((event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) && isDragging) {
            isDragging = false
            val norm = mapToNormalized(event.x, event.y)
            onTouchUp(norm?.first ?: 0.5f, norm?.second ?: 0.5f)
            return true
        }
        return handled || event.actionMasked == MotionEvent.ACTION_DOWN
    }

    override fun surfaceCreated(holder: SurfaceHolder) {
        synchronized(surfaceLock) {
            surfaceReady = true
            drawCurrentFrameLocked()
        }
    }

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
        synchronized(surfaceLock) {
            drawCurrentFrameLocked()
        }
    }

    override fun surfaceDestroyed(holder: SurfaceHolder) {
        synchronized(surfaceLock) {
            surfaceReady = false
        }
    }
}
