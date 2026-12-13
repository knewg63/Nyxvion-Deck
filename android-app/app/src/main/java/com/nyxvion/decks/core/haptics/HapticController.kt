package com.nyxvion.decks.core.haptics

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

class HapticController(context: Context) {
    private val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val mgr = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
        mgr?.defaultVibrator
    } else {
        @Suppress("DEPRECATION")
        context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
    }

    fun tick() {
        perform(durationMs = 12L, amplitude = 75, predefined = VibrationEffect.EFFECT_TICK)
    }

    fun keyPress() {
        perform(durationMs = 20L, amplitude = 135, predefined = VibrationEffect.EFFECT_CLICK)
    }

    fun click() {
        perform(durationMs = 16L, amplitude = 110, predefined = VibrationEffect.EFFECT_CLICK)
    }

    fun doubleClick() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            vibrateEffect(VibrationEffect.createPredefined(VibrationEffect.EFFECT_DOUBLE_CLICK))
        } else {
            perform(durationMs = 24L, amplitude = 150, predefined = VibrationEffect.EFFECT_CLICK)
        }
    }

    fun heavyConfirm() {
        perform(durationMs = 45L, amplitude = 220, predefined = VibrationEffect.EFFECT_HEAVY_CLICK)
    }

    fun errorPulse() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrateEffect(
                VibrationEffect.createWaveform(
                    longArrayOf(0L, 28L, 45L, 28L),
                    intArrayOf(0, 180, 0, 180),
                    -1
                )
            )
        } else {
            @Suppress("DEPRECATION")
            vibrator?.vibrate(longArrayOf(0L, 28L, 45L, 28L), -1)
        }
    }

    private fun perform(durationMs: Long, amplitude: Int, predefined: Int) {
        val v = vibrator ?: return
        if (!v.hasVibrator()) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            vibrateEffect(VibrationEffect.createPredefined(predefined))
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrateEffect(VibrationEffect.createOneShot(durationMs, amplitude))
        } else {
            @Suppress("DEPRECATION")
            v.vibrate(durationMs)
        }
    }

    private fun vibrateEffect(effect: VibrationEffect) {
        try {
            if (vibrator?.hasVibrator() == true) {
                vibrator.vibrate(effect)
            }
        } catch (_: SecurityException) {
            // Ignore if vibration permission is restricted by OEM policy
        }
    }
}
