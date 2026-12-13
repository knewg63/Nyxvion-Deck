package com.nyxvion.decks.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.Bedtime
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.Computer
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.PowerSettingsNew
import androidx.compose.material.icons.rounded.RestartAlt
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material.icons.rounded.SkipPrevious
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nyxvion.decks.data.model.AgentStatus
import com.nyxvion.decks.data.model.AudioState
import com.nyxvion.decks.data.model.NowPlayingState
import com.nyxvion.decks.data.model.TelemetrySnapshot
import com.nyxvion.decks.data.model.TrustedDevice
import com.nyxvion.decks.ui.components.HairlineCard
import com.nyxvion.decks.ui.components.HoldToConfirmButton
import com.nyxvion.decks.ui.components.SwitchPcDialog
import com.nyxvion.decks.ui.components.TelemetrySparkline
import com.nyxvion.decks.ui.theme.NyxColors
import kotlin.math.roundToInt

private data class PowerConfirmTarget(
    val action: String,
    val title: String,
    val description: String,
    val danger: Boolean
)

@Composable
fun SystemScreen(
    audioState: AudioState,
    nowPlaying: NowPlayingState,
    telemetry: TelemetrySnapshot?,
    agentStatus: AgentStatus,
    fallbackHostname: String?,
    devices: List<TrustedDevice>,
    currentDeviceId: String,
    onMediaAction: (String) -> Unit,
    onVolumeChange: (level: Int, withHaptic: Boolean) -> Unit,
    onStepVolume: (Int) -> Unit,
    onToggleMute: () -> Unit,
    onTickHaptic: () -> Unit,
    onExecutePower: (String) -> Unit,
    onSwitchPc: (String, (Boolean, String?) -> Unit) -> Unit,
    onRevokeDevice: (String) -> Unit,
    onLogout: () -> Unit
) {
    var pendingPowerConfirm by remember { mutableStateOf<PowerConfirmTarget?>(null) }
    var showSwitchPcDialog by remember { mutableStateOf(false) }
    var lastHapticStep by remember { mutableIntStateOf(-1) }

    pendingPowerConfirm?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingPowerConfirm = null },
            containerColor = NyxColors.Bg1,
            title = {
                Text(
                    text = target.title,
                    color = NyxColors.TextPrimary,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold
                )
            },
            text = {
                Text(
                    text = target.description,
                    color = NyxColors.TextSecondary,
                    fontSize = 13.sp
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        val act = target.action
                        pendingPowerConfirm = null
                        onExecutePower(act)
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (target.danger) NyxColors.StatusDanger else NyxColors.PrimaryButtonBg,
                        contentColor = if (target.danger) NyxColors.TextPrimary else NyxColors.PrimaryButtonFg
                    )
                ) {
                    Text("Onayla ve Uygula", fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingPowerConfirm = null }) {
                    Text("Vazgeç", color = NyxColors.TextSecondary)
                }
            }
        )
    }

    if (showSwitchPcDialog) {
        SwitchPcDialog(
            onSwitchInput = onSwitchPc,
            onDismiss = { showSwitchPcDialog = false }
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(NyxColors.Bg0)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // 1. Media & Windows Volume
        HairlineCard(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("MEDYA & SES", color = NyxColors.TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.8.sp)
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = nowPlaying.title?.takeIf { it.isNotBlank() } ?: "Medya Kontrolü",
                        color = NyxColors.TextPrimary,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (!nowPlaying.artist.isNullOrBlank()) {
                        Text(
                            text = nowPlaying.artist,
                            color = NyxColors.TextSecondary,
                            fontSize = 12.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                Surface(
                    onClick = onToggleMute,
                    shape = RoundedCornerShape(10.dp),
                    color = if (audioState.muted) NyxColors.StatusDanger.copy(alpha = 0.16f) else NyxColors.Bg3,
                    border = BorderStroke(
                        1.dp,
                        if (audioState.muted) NyxColors.StatusDanger else NyxColors.BorderStrong
                    )
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(
                            imageVector = if (audioState.muted) Icons.AutoMirrored.Rounded.VolumeOff else Icons.AutoMirrored.Rounded.VolumeUp,
                            contentDescription = "Sessiz",
                            tint = if (audioState.muted) NyxColors.StatusDanger else NyxColors.TextPrimary,
                            modifier = Modifier.size(16.dp)
                        )
                        Text(
                            text = if (audioState.muted) "SESSİZ" else "%${audioState.volume}",
                            color = if (audioState.muted) NyxColors.StatusDanger else NyxColors.TextPrimary,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }

            Spacer(Modifier.height(10.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Surface(
                    onClick = { onStepVolume(-5) },
                    shape = RoundedCornerShape(8.dp),
                    color = NyxColors.Bg1,
                    border = BorderStroke(1.dp, NyxColors.BorderSubtle)
                ) {
                    Text("-5", color = NyxColors.TextSecondary, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp))
                }

                Slider(
                    value = audioState.volume.toFloat(),
                    onValueChange = { raw ->
                        val lvl = raw.roundToInt().coerceIn(0, 100)
                        val stepBucket = lvl / 5
                        val haptic = stepBucket != lastHapticStep
                        lastHapticStep = stepBucket
                        onVolumeChange(lvl, haptic)
                    },
                    valueRange = 0f..100f,
                    colors = SliderDefaults.colors(
                        thumbColor = NyxColors.PrimaryButtonBg,
                        activeTrackColor = if (audioState.muted) NyxColors.StatusDanger else NyxColors.PrimaryButtonBg,
                        inactiveTrackColor = NyxColors.Bg3
                    ),
                    modifier = Modifier.weight(1f)
                )

                Surface(
                    onClick = { onStepVolume(5) },
                    shape = RoundedCornerShape(8.dp),
                    color = NyxColors.Bg1,
                    border = BorderStroke(1.dp, NyxColors.BorderSubtle)
                ) {
                    Text("+5", color = NyxColors.TextSecondary, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp))
                }
            }

            Spacer(Modifier.height(8.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                MediaTransportButton(
                    icon = Icons.Rounded.SkipPrevious,
                    label = "Önceki",
                    onClick = { onMediaAction("prev") },
                    modifier = Modifier.weight(1f)
                )
                MediaTransportButton(
                    icon = if (nowPlaying.playing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                    label = if (nowPlaying.playing) "Duraklat" else "Oynat",
                    emphasized = true,
                    onClick = { onMediaAction("play_pause") },
                    modifier = Modifier.weight(1.3f)
                )
                MediaTransportButton(
                    icon = Icons.Rounded.SkipNext,
                    label = "Sonraki",
                    onClick = { onMediaAction("next") },
                    modifier = Modifier.weight(1f)
                )
                MediaTransportButton(
                    icon = Icons.Rounded.Stop,
                    label = "Durdur",
                    onClick = { onMediaAction("stop") },
                    modifier = Modifier.weight(1f)
                )
            }
        }

        // 2. Live Telemetry
        HairlineCard(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("CANLI SİSTEM TELEMETRİSİ", color = NyxColors.TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.8.sp)
                Text(
                    text = telemetry?.let { formatUptime(it.uptime_sec) } ?: "--",
                    color = NyxColors.TextSecondary,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp
                )
            }

            Spacer(Modifier.height(12.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                MetricBox(
                    title = "CPU",
                    value = telemetry?.let { "%${it.cpu.percent.roundToInt()}" } ?: "--",
                    subtitle = telemetry?.let {
                        val freq = it.cpu.freq_mhz?.let { f -> " • ${f.roundToInt()} MHz" }.orEmpty()
                        "${it.cpu.cores_logical} çekirdek$freq"
                    } ?: "Veri bekleniyor",
                    history = telemetry?.cpu?.history.orEmpty(),
                    modifier = Modifier.weight(1f)
                )

                MetricBox(
                    title = "RAM",
                    value = telemetry?.let { "%${it.memory.percent.roundToInt()}" } ?: "--",
                    subtitle = telemetry?.let {
                        String.format("%.1f / %.1f GB", it.memory.used_gb, it.memory.total_gb)
                    } ?: "Veri bekleniyor",
                    history = telemetry?.memory?.history.orEmpty(),
                    modifier = Modifier.weight(1f)
                )
            }

            telemetry?.gpu?.let { gpu ->
                Spacer(Modifier.height(10.dp))
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = NyxColors.Bg1,
                    border = BorderStroke(1.dp, NyxColors.BorderSubtle),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("GPU", color = NyxColors.TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                            Text(
                                text = gpu.name ?: "Harici GPU",
                                color = NyxColors.TextPrimary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            val vram = if (gpu.vram_used_mb != null && gpu.vram_total_mb != null) {
                                "${gpu.vram_used_mb.roundToInt()} / ${gpu.vram_total_mb.roundToInt()} MB"
                            } else {
                                ""
                            }
                            val temp = gpu.temperature_c?.let { "${it.roundToInt()}°C" }.orEmpty()
                            val detail = listOf(vram, temp).filter { it.isNotEmpty() }.joinToString(" • ")
                            if (detail.isNotEmpty()) {
                                Text(detail, color = NyxColors.TextSecondary, fontSize = 11.sp)
                            }
                        }
                        Text(
                            text = gpu.utilization_percent?.let { "%${it.roundToInt()}" } ?: "--",
                            color = NyxColors.TextPrimary,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
        }

        // 3. Power Management (Hold-to-confirm + modal confirmation)
        HairlineCard(modifier = Modifier.fillMaxWidth()) {
            Text("GÜÇ YÖNETİMİ", color = NyxColors.TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.8.sp)
            Spacer(Modifier.height(4.dp))
            Text(
                text = "Yanlış dokunmayı önlemek için basılı tutun ve onaylayın.",
                color = NyxColors.TextSecondary,
                fontSize = 12.sp
            )
            Spacer(Modifier.height(10.dp))

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    HoldToConfirmButton(
                        label = "Kilitle",
                        icon = Icons.Rounded.Lock,
                        accentColor = NyxColors.TextPrimary,
                        onTickHaptic = onTickHaptic,
                        onConfirmed = {
                            pendingPowerConfirm = PowerConfirmTarget(
                                action = "lock",
                                title = "Bilgisayarı Kilitle",
                                description = "Windows oturumu kilitlenecek. Onaylıyor musunuz?",
                                danger = false
                            )
                        },
                        modifier = Modifier.weight(1f)
                    )
                    HoldToConfirmButton(
                        label = "Uyku",
                        icon = Icons.Rounded.Bedtime,
                        accentColor = NyxColors.StatusWarning,
                        onTickHaptic = onTickHaptic,
                        onConfirmed = {
                            pendingPowerConfirm = PowerConfirmTarget(
                                action = "sleep",
                                title = "Uyku Moduna Al",
                                description = "Bilgisayar uyku moduna geçirilecek. Onaylıyor musunuz?",
                                danger = false
                            )
                        },
                        modifier = Modifier.weight(1f)
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    HoldToConfirmButton(
                        label = "Yeniden Başlat",
                        icon = Icons.Rounded.RestartAlt,
                        accentColor = NyxColors.StatusWarning,
                        onTickHaptic = onTickHaptic,
                        onConfirmed = {
                            pendingPowerConfirm = PowerConfirmTarget(
                                action = "restart",
                                title = "Yeniden Başlat",
                                description = "Bilgisayar 5 saniye içinde yeniden başlatılacak.",
                                danger = true
                            )
                        },
                        modifier = Modifier.weight(1f)
                    )
                    HoldToConfirmButton(
                        label = "Kapat",
                        icon = Icons.Rounded.PowerSettingsNew,
                        accentColor = NyxColors.StatusDanger,
                        onTickHaptic = onTickHaptic,
                        onConfirmed = {
                            pendingPowerConfirm = PowerConfirmTarget(
                                action = "shutdown",
                                title = "Bilgisayarı Kapat",
                                description = "Bilgisayar 5 saniye içinde tamamen kapatılacak.",
                                danger = true
                            )
                        },
                        modifier = Modifier.weight(1f)
                    )
                }

                Surface(
                    onClick = { onExecutePower("abort") },
                    shape = RoundedCornerShape(9.dp),
                    color = NyxColors.Bg1,
                    border = BorderStroke(1.dp, NyxColors.BorderSubtle),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(vertical = 10.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Cancel,
                            contentDescription = null,
                            tint = NyxColors.TextSecondary,
                            modifier = Modifier.size(15.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text("Zamanlanmış Güç Komutunu İptal Et", color = NyxColors.TextSecondary, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                    }
                }
            }
        }

        // 4. Connected PC & Devices + Logout
        HairlineCard(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.Computer, contentDescription = null, tint = NyxColors.TextPrimary, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Column {
                        Text(
                            text = agentStatus.hostname ?: fallbackHostname ?: "Bağlı PC",
                            color = NyxColors.TextPrimary,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        Text(
                            text = if (agentStatus.connected) {
                                "${agentStatus.platform ?: "Windows"} • v${agentStatus.agent_version ?: "2.x"}"
                            } else {
                                "PC ajan bağlantısı bekleniyor"
                            },
                            color = NyxColors.TextMuted,
                            fontSize = 11.sp
                        )
                    }
                }

                Surface(
                    onClick = { showSwitchPcDialog = true },
                    shape = RoundedCornerShape(9.dp),
                    color = NyxColors.PrimaryButtonBg
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(Icons.Rounded.SwapHoriz, contentDescription = null, tint = NyxColors.PrimaryButtonFg, modifier = Modifier.size(15.dp))
                        Text("PC Değiştir", color = NyxColors.PrimaryButtonFg, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }

            if (devices.isNotEmpty()) {
                Spacer(Modifier.height(12.dp))
                Text("YETKİLİ CİHAZLAR", color = NyxColors.TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.8.sp)
                Spacer(Modifier.height(6.dp))
                devices.forEach { dev ->
                    val isSelf = dev.device_id == currentDeviceId
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                            Box(
                                modifier = Modifier
                                    .size(7.dp)
                                    .clip(CircleShape)
                                    .background(if (dev.online) NyxColors.StatusOnline else NyxColors.TextMuted)
                            )
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = if (isSelf) "${dev.device_name} (Bu Cihaz)" else dev.device_name,
                                color = NyxColors.TextPrimary,
                                fontSize = 12.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        if (!isSelf) {
                            IconButton(onClick = { onRevokeDevice(dev.device_id) }, modifier = Modifier.size(28.dp)) {
                                Icon(
                                    imageVector = Icons.Rounded.DeleteOutline,
                                    contentDescription = "Yetkiyi Kaldır",
                                    tint = NyxColors.StatusDanger,
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                        }
                    }
                }
            }

            Spacer(Modifier.height(12.dp))
            Surface(
                onClick = onLogout,
                shape = RoundedCornerShape(10.dp),
                color = NyxColors.Bg1,
                border = BorderStroke(1.dp, NyxColors.StatusDanger.copy(alpha = 0.45f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(vertical = 11.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Rounded.Logout,
                        contentDescription = null,
                        tint = NyxColors.StatusDanger,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(Modifier.width(6.dp))
                    Text("Oturumu Kapat", color = NyxColors.StatusDanger, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

@Composable
private fun MediaTransportButton(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    emphasized: Boolean = false,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(10.dp),
        color = if (emphasized) NyxColors.PrimaryButtonBg else NyxColors.Bg1,
        border = BorderStroke(1.dp, if (emphasized) NyxColors.PrimaryButtonBg else NyxColors.BorderSubtle),
        modifier = modifier
    ) {
        Column(
            modifier = Modifier.padding(vertical = 9.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Icon(
                imageVector = icon,
                contentDescription = label,
                tint = if (emphasized) NyxColors.PrimaryButtonFg else NyxColors.TextPrimary,
                modifier = Modifier.size(18.dp)
            )
            Spacer(Modifier.height(2.dp))
            Text(
                text = label,
                color = if (emphasized) NyxColors.PrimaryButtonFg else NyxColors.TextSecondary,
                fontSize = 10.sp,
                fontWeight = FontWeight.Medium
            )
        }
    }
}

@Composable
private fun MetricBox(
    title: String,
    value: String,
    subtitle: String,
    history: List<Double>,
    modifier: Modifier = Modifier
) {
    Surface(
        shape = RoundedCornerShape(10.dp),
        color = NyxColors.Bg1,
        border = BorderStroke(1.dp, NyxColors.BorderSubtle),
        modifier = modifier
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(title, color = NyxColors.TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                Text(value, color = NyxColors.TextPrimary, fontFamily = FontFamily.Monospace, fontSize = 17.sp, fontWeight = FontWeight.Bold)
            }
            Spacer(Modifier.height(4.dp))
            Text(subtitle, color = NyxColors.TextSecondary, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(8.dp))
            TelemetrySparkline(
                values = history,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(34.dp)
            )
        }
    }
}

private fun formatUptime(seconds: Long): String {
    if (seconds <= 0L) return "0dk"
    val h = seconds / 3600
    val m = (seconds % 3600) / 60
    return if (h > 0) "${h}s ${m}dk" else "${m}dk"
}
