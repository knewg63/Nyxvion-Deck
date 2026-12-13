package com.nyxvion.decks.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.KeyboardArrowUp
import androidx.compose.material.icons.rounded.KeyboardCapslock
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nyxvion.decks.core.storage.UserSettings
import com.nyxvion.decks.ui.theme.NyxColors
import kotlin.math.abs
import kotlin.math.hypot

private data class ShortcutChip(
    val label: String,
    val keys: List<String>? = null,
    val tapKey: String? = null
)

private val QUICK_SHORTCUTS = listOf(
    ShortcutChip("Ctrl+C", keys = listOf("ctrl", "c")),
    ShortcutChip("Ctrl+V", keys = listOf("ctrl", "v")),
    ShortcutChip("Ctrl+Z", keys = listOf("ctrl", "z")),
    ShortcutChip("Alt+Tab", keys = listOf("alt", "tab")),
    ShortcutChip("Win+D", keys = listOf("win", "d")),
    ShortcutChip("Win+Shift+S", keys = listOf("win", "shift", "s")),
    ShortcutChip("Esc", tapKey = "esc"),
    ShortcutChip("Tab", tapKey = "tab"),
    ShortcutChip("Enter", tapKey = "enter"),
    ShortcutChip("Sil", tapKey = "backspace")
)

@Composable
fun TouchpadScreen(
    settings: UserSettings,
    onMouseMove: (dx: Float, dy: Float) -> Unit,
    onMouseClick: (button: String, count: Int) -> Unit,
    onMouseDown: (button: String) -> Unit,
    onMouseUp: (button: String) -> Unit,
    onMouseScroll: (dx: Float, dy: Float) -> Unit,
    onKeyboardType: (String) -> Unit,
    onKeyboardTap: (String) -> Unit,
    onKeyboardHotkey: (List<String>) -> Unit,
    onUpdateSettings: (sensitivity: Float, acceleration: Boolean) -> Unit
) {
    var textInput by remember { mutableStateOf("") }
    var showFnDrawer by remember { mutableStateOf(false) }
    var showSettingsDialog by remember { mutableStateOf(false) }
    var isDraggingHold by remember { mutableStateOf(false) }

    // VSync-coalesced move and scroll accumulators
    val accumulator = remember {
        object {
            var moveDx = 0f
            var moveDy = 0f
            var scrollDx = 0f
            var scrollDy = 0f
        }
    }

    LaunchedEffect(Unit) {
        while (true) {
            withFrameNanos {
                val mdx = accumulator.moveDx
                val mdy = accumulator.moveDy
                if (abs(mdx) > 0.01f || abs(mdy) > 0.01f) {
                    accumulator.moveDx = 0f
                    accumulator.moveDy = 0f
                    onMouseMove(mdx, mdy)
                }
                val sdx = accumulator.scrollDx
                val sdy = accumulator.scrollDy
                if (abs(sdx) > 0.01f || abs(sdy) > 0.01f) {
                    accumulator.scrollDx = 0f
                    accumulator.scrollDy = 0f
                    onMouseScroll(sdx, sdy)
                }
            }
        }
    }

    if (showSettingsDialog) {
        TouchpadSettingsDialog(
            initialSensitivity = settings.touchpadSensitivity,
            initialAcceleration = settings.touchpadAcceleration,
            onSave = { sens, accel ->
                onUpdateSettings(sens, accel)
                showSettingsDialog = false
            },
            onDismiss = { showSettingsDialog = false }
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(NyxColors.Bg0)
            .imePadding()
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        // Quick shortcut strip + F-keys / settings toggles
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(
                modifier = Modifier
                    .weight(1f)
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                QUICK_SHORTCUTS.forEach { chip ->
                    Surface(
                        onClick = {
                            if (chip.keys != null) onKeyboardHotkey(chip.keys)
                            else if (chip.tapKey != null) onKeyboardTap(chip.tapKey)
                        },
                        shape = RoundedCornerShape(8.dp),
                        color = NyxColors.Bg2,
                        border = BorderStroke(1.dp, NyxColors.BorderSubtle)
                    ) {
                        Text(
                            text = chip.label,
                            color = NyxColors.TextPrimary,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                        )
                    }
                }
            }

            Spacer(Modifier.width(6.dp))

            Surface(
                onClick = { showFnDrawer = !showFnDrawer },
                shape = RoundedCornerShape(8.dp),
                color = if (showFnDrawer) NyxColors.PrimaryButtonBg else NyxColors.Bg2,
                border = BorderStroke(1.dp, NyxColors.BorderStrong)
            ) {
                Icon(
                    imageVector = Icons.Rounded.KeyboardCapslock,
                    contentDescription = "F1-F12 ve Ok Tuşları",
                    tint = if (showFnDrawer) NyxColors.PrimaryButtonFg else NyxColors.TextPrimary,
                    modifier = Modifier
                        .padding(7.dp)
                        .size(16.dp)
                )
            }

            Spacer(Modifier.width(6.dp))

            Surface(
                onClick = { showSettingsDialog = true },
                shape = RoundedCornerShape(8.dp),
                color = NyxColors.Bg2,
                border = BorderStroke(1.dp, NyxColors.BorderStrong)
            ) {
                Icon(
                    imageVector = Icons.Rounded.Tune,
                    contentDescription = "Hassasiyet",
                    tint = NyxColors.TextPrimary,
                    modifier = Modifier
                        .padding(7.dp)
                        .size(16.dp)
                )
            }
        }

        // Expandable F1-F12 + Arrow keys drawer
        AnimatedVisibility(visible = showFnDrawer) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(NyxColors.Bg1)
                    .border(1.dp, NyxColors.BorderSubtle, RoundedCornerShape(10.dp))
                    .padding(8.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    (1..12).forEach { idx ->
                        val key = "f$idx"
                        Surface(
                            onClick = { onKeyboardTap(key) },
                            shape = RoundedCornerShape(7.dp),
                            color = NyxColors.Bg2,
                            border = BorderStroke(1.dp, NyxColors.BorderSubtle)
                        ) {
                            Text(
                                text = "F$idx",
                                color = NyxColors.TextPrimary,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Medium,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                            )
                        }
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    listOf(
                        "left" to Icons.AutoMirrored.Rounded.KeyboardArrowLeft,
                        "up" to Icons.Rounded.KeyboardArrowUp,
                        "down" to Icons.Rounded.KeyboardArrowDown,
                        "right" to Icons.AutoMirrored.Rounded.KeyboardArrowRight
                    ).forEach { (dir, icon) ->
                        Surface(
                            onClick = { onKeyboardTap(dir) },
                            shape = RoundedCornerShape(7.dp),
                            color = NyxColors.Bg2,
                            border = BorderStroke(1.dp, NyxColors.BorderSubtle),
                            modifier = Modifier.weight(1f)
                        ) {
                            Box(
                                modifier = Modifier.padding(vertical = 6.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    imageVector = icon,
                                    contentDescription = dir,
                                    tint = NyxColors.TextPrimary,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                    }
                    Surface(
                        onClick = { onKeyboardTap("space") },
                        shape = RoundedCornerShape(7.dp),
                        color = NyxColors.Bg2,
                        border = BorderStroke(1.dp, NyxColors.BorderSubtle),
                        modifier = Modifier.weight(1.4f)
                    ) {
                        Box(
                            modifier = Modifier.padding(vertical = 7.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text("BOŞLUK", color = NyxColors.TextSecondary, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }

        // Instant keyboard text send bar
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedTextField(
                value = textInput,
                onValueChange = { textInput = it },
                placeholder = { Text("PC'ye metin yazdır...", color = NyxColors.TextMuted, fontSize = 13.sp) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(
                    onSend = {
                        if (textInput.isNotEmpty()) {
                            onKeyboardType(textInput)
                            textInput = ""
                        }
                    }
                ),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = NyxColors.Bg1,
                    unfocusedContainerColor = NyxColors.Bg1,
                    focusedBorderColor = NyxColors.BorderStrong,
                    unfocusedBorderColor = NyxColors.BorderSubtle,
                    focusedTextColor = NyxColors.TextPrimary,
                    unfocusedTextColor = NyxColors.TextPrimary,
                    cursorColor = NyxColors.TextPrimary
                ),
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.weight(1f)
            )

            Surface(
                onClick = {
                    if (textInput.isNotEmpty()) {
                        onKeyboardType(textInput)
                        textInput = ""
                    } else {
                        onKeyboardTap("enter")
                    }
                },
                shape = RoundedCornerShape(10.dp),
                color = NyxColors.PrimaryButtonBg,
                modifier = Modifier.size(50.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Rounded.Send,
                        contentDescription = "Gönder",
                        tint = NyxColors.PrimaryButtonFg,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }
        }

        // Full-area precision matte obsidian touchpad
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .clip(RoundedCornerShape(16.dp))
                .background(NyxColors.Bg1)
                .border(
                    width = 1.dp,
                    color = if (isDraggingHold) NyxColors.TextPrimary else NyxColors.BorderStrong,
                    shape = RoundedCornerShape(16.dp)
                )
                .pointerInput(Unit) {
                    var lastTapUpTime = 0L
                    var lastTapPos = Offset.Zero

                    awaitPointerEventScope {
                        while (true) {
                            val downEvent = awaitPointerEvent()
                            if (downEvent.type != PointerEventType.Press) continue

                            val firstDown = downEvent.changes.firstOrNull { it.pressed } ?: continue
                            val downTime = System.currentTimeMillis()
                            val downPos = firstDown.position
                            var maxPointers = downEvent.changes.count { it.pressed }
                            var totalTravel = 0f
                            var prevCentroid = downPos
                            var dragButtonDown = false

                            // Detect double-tap & hold to enter drag-and-drop mode
                            val isDoubleTapCandidate =
                                (downTime - lastTapUpTime) <= 260L &&
                                    hypot(downPos.x - lastTapPos.x, downPos.y - lastTapPos.y) < 70f

                            while (true) {
                                val event = awaitPointerEvent()
                                val pressed = event.changes.filter { it.pressed }
                                if (pressed.isEmpty()) {
                                    // All fingers lifted
                                    val upTime = System.currentTimeMillis()
                                    val duration = upTime - downTime
                                    if (dragButtonDown) {
                                        onMouseUp("left")
                                        isDraggingHold = false
                                    } else if (totalTravel < 18f && duration < 260L) {
                                        if (maxPointers >= 2) {
                                            onMouseClick("right", 1)
                                            lastTapUpTime = 0L
                                        } else {
                                            if (isDoubleTapCandidate) {
                                                onMouseClick("left", 2)
                                                lastTapUpTime = 0L
                                            } else {
                                                onMouseClick("left", 1)
                                                lastTapUpTime = upTime
                                                lastTapPos = downPos
                                            }
                                        }
                                    }
                                    break
                                }

                                maxPointers = maxOf(maxPointers, pressed.size)
                                val centroid = pressed
                                    .fold(Offset.Zero) { acc, ch -> acc + ch.position } / pressed.size.toFloat()

                                val delta = centroid - prevCentroid
                                prevCentroid = centroid

                                // Guard against large centroid jump when 2nd finger joins or leaves
                                if (pressed.size == event.changes.count { it.previousPressed }) {
                                    val dist = hypot(delta.x, delta.y)
                                    totalTravel += dist

                                    if (pressed.size == 1) {
                                        if (isDoubleTapCandidate && !dragButtonDown && totalTravel > 12f) {
                                            dragButtonDown = true
                                            isDraggingHold = true
                                            onMouseDown("left")
                                        }
                                        accumulator.moveDx += delta.x * 0.85f
                                        accumulator.moveDy += delta.y * 0.85f
                                    } else if (pressed.size >= 2) {
                                        accumulator.scrollDx += delta.x * 0.08f
                                        accumulator.scrollDy += delta.y * 0.14f
                                    }
                                }

                                event.changes.forEach { it.consume() }
                            }
                        }
                    }
                }
        ) {
            // Subtle precision dot-grid surface texture
            Canvas(modifier = Modifier.fillMaxSize()) {
                val step = 22.dp.toPx()
                val dotColor = Color(0x0BFFFFFF)
                var x = step
                while (x < size.width) {
                    var y = step
                    while (y < size.height) {
                        drawCircle(color = dotColor, radius = 1.dp.toPx(), center = Offset(x, y))
                        y += step
                    }
                    x += step
                }
            }

            Column(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .padding(14.dp)
            ) {
                Text(
                    text = if (isDraggingHold) "SÜRÜKLE-BIRAK AKTİF" else "TOUCHPAD",
                    color = if (isDraggingHold) NyxColors.TextPrimary else NyxColors.TextMuted,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 1.sp
                )
                Text(
                    text = "1 parmak: imleç/sol tık • 2 parmak: kaydır/sağ tık • çift dokun-tut: sürükle",
                    color = NyxColors.TextMuted.copy(alpha = 0.7f),
                    fontSize = 10.sp
                )
            }
        }

        // Physical bottom mouse buttons
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(44.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Surface(
                onClick = { onMouseClick("left", 1) },
                shape = RoundedCornerShape(10.dp),
                color = NyxColors.Bg2,
                border = BorderStroke(1.dp, NyxColors.BorderStrong),
                modifier = Modifier
                    .weight(1.3f)
                    .fillMaxSize()
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Text("Sol Tık", color = NyxColors.TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                }
            }

            Surface(
                onClick = { onMouseClick("middle", 1) },
                shape = RoundedCornerShape(10.dp),
                color = NyxColors.Bg2,
                border = BorderStroke(1.dp, NyxColors.BorderSubtle),
                modifier = Modifier
                    .weight(0.65f)
                    .fillMaxSize()
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Text("Orta", color = NyxColors.TextSecondary, fontSize = 11.sp, fontWeight = FontWeight.Medium)
                }
            }

            Surface(
                onClick = { onMouseClick("right", 1) },
                shape = RoundedCornerShape(10.dp),
                color = NyxColors.Bg2,
                border = BorderStroke(1.dp, NyxColors.BorderStrong),
                modifier = Modifier
                    .weight(1.3f)
                    .fillMaxSize()
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Text("Sağ Tık", color = NyxColors.TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                }
            }
        }
    }
}

@Composable
private fun TouchpadSettingsDialog(
    initialSensitivity: Float,
    initialAcceleration: Boolean,
    onSave: (Float, Boolean) -> Unit,
    onDismiss: () -> Unit
) {
    var sensitivity by remember { mutableFloatStateOf(initialSensitivity) }
    var acceleration by remember { mutableStateOf(initialAcceleration) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = NyxColors.Bg1,
        title = {
            Text("Touchpad Ayarları", color = NyxColors.TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Column {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text("İmleç Hassasiyeti", color = NyxColors.TextSecondary, fontSize = 12.sp)
                        Text(
                            text = String.format("%.1fx", sensitivity),
                            color = NyxColors.TextPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                    Slider(
                        value = sensitivity,
                        onValueChange = { sensitivity = it },
                        valueRange = 0.5f..3.5f,
                        colors = SliderDefaults.colors(
                            thumbColor = NyxColors.PrimaryButtonBg,
                            activeTrackColor = NyxColors.PrimaryButtonBg,
                            inactiveTrackColor = NyxColors.Bg3
                        )
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text("Hızlandırma (Acceleration)", color = NyxColors.TextSecondary, fontSize = 12.sp)
                    Switch(
                        checked = acceleration,
                        onCheckedChange = { acceleration = it },
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = NyxColors.PrimaryButtonFg,
                            checkedTrackColor = NyxColors.PrimaryButtonBg,
                            uncheckedThumbColor = NyxColors.TextSecondary,
                            uncheckedTrackColor = NyxColors.Bg3
                        )
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { onSave(sensitivity, acceleration) },
                colors = ButtonDefaults.buttonColors(
                    containerColor = NyxColors.PrimaryButtonBg,
                    contentColor = NyxColors.PrimaryButtonFg
                )
            ) {
                Text("Uygula", fontWeight = FontWeight.SemiBold)
            }
        }
    )
}
