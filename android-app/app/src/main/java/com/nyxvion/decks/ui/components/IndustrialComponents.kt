package com.nyxvion.decks.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Undo
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.Apps
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.Code
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.ContentPaste
import androidx.compose.material.icons.rounded.DesktopWindows
import androidx.compose.material.icons.rounded.Folder
import androidx.compose.material.icons.rounded.Keyboard
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.MusicNote
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.PowerSettingsNew
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.automirrored.rounded.ShowChart
import androidx.compose.material.icons.rounded.Terminal
import androidx.compose.material.icons.rounded.Videocam
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nyxvion.decks.data.model.AgentStatus
import com.nyxvion.decks.data.network.SocketConnectionState
import com.nyxvion.decks.ui.theme.NyxColors
import kotlinx.coroutines.delay

@Composable
fun HairlineCard(
    modifier: Modifier = Modifier,
    containerColor: Color = NyxColors.Bg2,
    borderColor: Color = NyxColors.BorderSubtle,
    cornerRadius: Dp = 12.dp,
    contentPadding: Dp = 14.dp,
    content: @Composable ColumnScope.() -> Unit
) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(cornerRadius),
        color = containerColor,
        border = BorderStroke(1.dp, borderColor)
    ) {
        Column(
            modifier = Modifier.padding(contentPadding),
            content = content
        )
    }
}

@Composable
fun ConnectionStatusPill(
    wsState: SocketConnectionState,
    agentStatus: AgentStatus,
    fallbackHostname: String?,
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null
) {
    val dotColor = when {
        wsState == SocketConnectionState.CONNECTING -> NyxColors.StatusConnecting
        wsState == SocketConnectionState.DISCONNECTED -> NyxColors.StatusDanger
        agentStatus.connected -> NyxColors.StatusOnline
        else -> NyxColors.StatusWarning
    }
    val label = when {
        wsState == SocketConnectionState.CONNECTING -> "Bağlanıyor"
        wsState == SocketConnectionState.DISCONNECTED -> "Çevrimdışı"
        agentStatus.connected -> agentStatus.hostname?.takeIf { it.isNotBlank() }
            ?: fallbackHostname?.takeIf { it.isNotBlank() }
            ?: "PC Bağlı"
        else -> "PC Bekleniyor"
    }

    Surface(
        modifier = modifier,
        onClick = { onClick?.invoke() },
        enabled = onClick != null,
        shape = CircleShape,
        color = NyxColors.Bg2,
        border = BorderStroke(1.dp, NyxColors.BorderStrong)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(7.dp)
                    .clip(CircleShape)
                    .background(dotColor)
            )
            Text(
                text = label,
                color = NyxColors.TextPrimary,
                fontSize = 11.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

object DeckIconMapper {
    val availableIcons: List<Pair<String, String>> = listOf(
        "zap" to "Makro",
        "globe" to "Web",
        "copy" to "Kopyala",
        "clipboard" to "Yapıştır",
        "monitor" to "Monitör",
        "layers" to "Pencere",
        "camera" to "Ekran G.",
        "activity" to "Sistem",
        "undo" to "Geri Al",
        "terminal" to "Terminal",
        "keyboard" to "Klavye",
        "play" to "Medya",
        "volume" to "Ses",
        "mic" to "Mikrofon",
        "music" to "Müzik",
        "obs" to "OBS",
        "folder" to "Klasör",
        "link" to "Bağlantı",
        "code" to "Kod",
        "apps" to "Uygulama",
        "settings" to "Ayarlar",
        "power" to "Güç"
    )

    fun resolve(name: String): ImageVector {
        return when (name.trim().lowercase()) {
            "globe", "web", "browser" -> Icons.Rounded.Public
            "copy" -> Icons.Rounded.ContentCopy
            "clipboard", "paste" -> Icons.Rounded.ContentPaste
            "monitor", "desktop", "screen" -> Icons.Rounded.DesktopWindows
            "layers", "window" -> Icons.Rounded.Layers
            "camera", "snip", "screenshot" -> Icons.Rounded.CameraAlt
            "activity", "chart", "stats" -> Icons.AutoMirrored.Rounded.ShowChart
            "undo" -> Icons.AutoMirrored.Rounded.Undo
            "terminal", "cmd" -> Icons.Rounded.Terminal
            "keyboard", "text" -> Icons.Rounded.Keyboard
            "play", "media" -> Icons.Rounded.PlayArrow
            "volume", "sound", "audio" -> Icons.AutoMirrored.Rounded.VolumeUp
            "mic", "microphone" -> Icons.Rounded.Mic
            "music" -> Icons.Rounded.MusicNote
            "obs", "video", "cam" -> Icons.Rounded.Videocam
            "folder", "file" -> Icons.Rounded.Folder
            "link", "url" -> Icons.Rounded.Link
            "code" -> Icons.Rounded.Code
            "apps", "app" -> Icons.Rounded.Apps
            "settings" -> Icons.Rounded.Settings
            "power" -> Icons.Rounded.PowerSettingsNew
            else -> Icons.Rounded.Bolt
        }
    }
}

@Composable
fun TelemetrySparkline(
    values: List<Double>,
    modifier: Modifier = Modifier,
    lineColor: Color = NyxColors.TextPrimary,
    fillColor: Color = Color(0x16FFFFFF)
) {
    Canvas(modifier = modifier) {
        if (values.size < 2) return@Canvas
        val w = size.width
        val h = size.height
        val count = values.size
        val stepX = w / (count - 1).coerceAtLeast(1)

        val linePath = Path()
        val fillPath = Path()

        values.forEachIndexed { idx, v ->
            val clamped = (v.toFloat() / 100f).coerceIn(0f, 1f)
            val x = idx * stepX
            val y = h - (clamped * (h - 4f)) - 2f
            if (idx == 0) {
                linePath.moveTo(x, y)
                fillPath.moveTo(x, h)
                fillPath.lineTo(x, y)
            } else {
                linePath.lineTo(x, y)
                fillPath.lineTo(x, y)
            }
        }
        fillPath.lineTo(w, h)
        fillPath.close()

        drawPath(path = fillPath, color = fillColor)
        drawPath(
            path = linePath,
            color = lineColor,
            style = Stroke(width = 1.6.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round)
        )
        // Subtle baseline
        drawLine(
            color = NyxColors.BorderSubtle,
            start = Offset(0f, h - 1f),
            end = Offset(w, h - 1f),
            strokeWidth = 1.dp.toPx()
        )
    }
}

@Composable
fun HoldToConfirmButton(
    label: String,
    icon: ImageVector,
    accentColor: Color,
    holdDurationMs: Long = 1100L,
    onTickHaptic: () -> Unit,
    onConfirmed: () -> Unit,
    modifier: Modifier = Modifier
) {
    var holding by remember { mutableStateOf(false) }
    var progress by remember { mutableFloatStateOf(0f) }

    val animatedProgress by animateFloatAsState(
        targetValue = progress,
        animationSpec = tween(durationMillis = 40),
        label = "hold_progress"
    )

    LaunchedEffect(holding) {
        if (!holding) {
            progress = 0f
            return@LaunchedEffect
        }
        val start = System.currentTimeMillis()
        var lastTickStage = 0
        onTickHaptic()
        while (holding) {
            val elapsed = System.currentTimeMillis() - start
            val p = (elapsed.toFloat() / holdDurationMs.toFloat()).coerceIn(0f, 1f)
            progress = p
            val stage = (p * 4f).toInt()
            if (stage > lastTickStage && p < 1f) {
                lastTickStage = stage
                onTickHaptic()
            }
            if (p >= 1f) {
                holding = false
                progress = 0f
                onConfirmed()
                break
            }
            delay(25L)
        }
    }

    Box(
        modifier = modifier
            .clip(RoundedCornerShape(10.dp))
            .background(if (holding) NyxColors.Bg3 else NyxColors.Bg1)
            .border(
                width = 1.dp,
                color = if (holding) accentColor.copy(alpha = 0.7f) else NyxColors.BorderStrong,
                shape = RoundedCornerShape(10.dp)
            )
            .pointerInput(Unit) {
                awaitEachGesture {
                    awaitFirstDown(requireUnconsumed = false)
                    holding = true
                    waitForUpOrCancellation()
                    holding = false
                }
            }
    ) {
        // Fill bar showing hold progress
        Box(
            modifier = Modifier
                .matchParentSize()
                .background(Color.Transparent)
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(animatedProgress)
                    .height(54.dp)
                    .background(accentColor.copy(alpha = 0.18f))
            )
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(54.dp)
                .padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = icon,
                    contentDescription = label,
                    tint = accentColor,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.width(10.dp))
                Text(
                    text = label,
                    color = NyxColors.TextPrimary,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium
                )
            }
            Text(
                text = if (holding) "${(animatedProgress * 100).toInt()}%" else "BASILI TUT",
                color = if (holding) accentColor else NyxColors.TextMuted,
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = 0.6.sp
            )
        }
    }
}
