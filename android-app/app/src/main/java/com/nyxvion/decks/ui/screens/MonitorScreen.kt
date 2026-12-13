package com.nyxvion.decks.ui.screens

import android.content.res.Configuration
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.TouchApp
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.nyxvion.decks.data.model.AgentMonitor
import com.nyxvion.decks.data.network.SocketConnectionState
import com.nyxvion.decks.data.screen.DecodedNxFrame
import com.nyxvion.decks.state.ScreenViewerUiState
import com.nyxvion.decks.ui.theme.NyxColors

@Composable
fun MonitorScreen(
    screenState: ScreenViewerUiState,
    monitors: List<AgentMonitor>,
    monitorSource: String,
    registerFrameListener: (((DecodedNxFrame) -> Unit)?) -> Unit,
    onUpdateConfig: (monitor: Int, fps: Int, quality: Int, maxWidth: Int) -> Unit,
    onToggleTouchControl: () -> Unit,
    onReconnect: () -> Unit,
    onTouchTap: (x: Float, y: Float, button: String, count: Int) -> Unit,
    onTouchDown: (x: Float, y: Float) -> Unit,
    onTouchMove: (x: Float, y: Float) -> Unit,
    onTouchUp: (x: Float, y: Float) -> Unit
) {
    val isLandscape = LocalConfiguration.current.orientation == Configuration.ORIENTATION_LANDSCAPE
    var controlsExpanded by remember(isLandscape) { mutableStateOf(!isLandscape) }
    var surfaceRef by remember { mutableStateOf<NxScreenSurfaceView?>(null) }

    DisposableEffect(surfaceRef) {
        val view = surfaceRef
        if (view != null) {
            registerFrameListener { frame ->
                view.renderFrame(frame)
            }
        }
        onDispose {
            registerFrameListener(null)
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(NyxColors.Bg0)
    ) {
        Column(modifier = Modifier.fillMaxSize()) {
            AnimatedVisibility(visible = controlsExpanded) {
                MonitorControlPanel(
                    screenState = screenState,
                    monitors = monitors,
                    monitorSource = monitorSource,
                    onUpdateConfig = onUpdateConfig,
                    onToggleTouchControl = onToggleTouchControl,
                    onReconnect = onReconnect
                )
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .background(NyxColors.Bg0)
            ) {
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { ctx ->
                        NxScreenSurfaceView(
                            context = ctx,
                            onTouchTap = onTouchTap,
                            onTouchDown = onTouchDown,
                            onTouchMove = onTouchMove,
                            onTouchUp = onTouchUp
                        ).also { surfaceRef = it }
                    },
                    update = { view ->
                        view.touchControlEnabled = screenState.touchControlEnabled
                    }
                )

                // Status overlay when disconnected / connecting
                if (screenState.connectionState != SocketConnectionState.CONNECTED) {
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = NyxColors.Bg1.copy(alpha = 0.9f),
                        border = BorderStroke(1.dp, NyxColors.BorderStrong),
                        modifier = Modifier.align(Alignment.Center)
                    ) {
                        Text(
                            text = if (screenState.connectionState == SocketConnectionState.CONNECTING) {
                                "Canlı ekran akışı bağlanıyor..."
                            } else {
                                "Ekran bağlantısı kesildi"
                            },
                            color = NyxColors.TextPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp)
                        )
                    }
                }

                // Floating compact telemetry + toggle controls pill (always reachable in landscape fullscreen)
                Row(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(10.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Surface(
                        shape = CircleShape,
                        color = NyxColors.Bg1.copy(alpha = 0.88f),
                        border = BorderStroke(1.dp, NyxColors.BorderStrong)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(6.dp)
                                    .clip(CircleShape)
                                    .background(
                                        when (screenState.connectionState) {
                                            SocketConnectionState.CONNECTED -> NyxColors.StatusOnline
                                            SocketConnectionState.CONNECTING -> NyxColors.StatusConnecting
                                            SocketConnectionState.DISCONNECTED -> NyxColors.StatusDanger
                                        }
                                    )
                            )
                            Text(
                                text = "${screenState.decodedFps} FPS • E${screenState.activeMonitor}",
                                color = NyxColors.TextPrimary,
                                fontFamily = FontFamily.Monospace,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }

                    Surface(
                        onClick = { controlsExpanded = !controlsExpanded },
                        shape = CircleShape,
                        color = if (controlsExpanded) NyxColors.PrimaryButtonBg else NyxColors.Bg1.copy(alpha = 0.88f),
                        border = BorderStroke(1.dp, NyxColors.BorderStrong)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Tune,
                            contentDescription = "Yayın Ayarları",
                            tint = if (controlsExpanded) NyxColors.PrimaryButtonFg else NyxColors.TextPrimary,
                            modifier = Modifier
                                .padding(7.dp)
                                .size(15.dp)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun MonitorControlPanel(
    screenState: ScreenViewerUiState,
    monitors: List<AgentMonitor>,
    monitorSource: String,
    onUpdateConfig: (monitor: Int, fps: Int, quality: Int, maxWidth: Int) -> Unit,
    onToggleTouchControl: () -> Unit,
    onReconnect: () -> Unit
) {
    val monitorList = monitors.ifEmpty {
        listOf(AgentMonitor(index = 1, width = 1920, height = 1080, label = "Ekran 1"))
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(NyxColors.Bg1)
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        // Monitors + Touch + Reconnect
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                modifier = Modifier
                    .weight(1f)
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                monitorList.forEach { mon ->
                    val sel = screenState.activeMonitor == mon.index
                    ConfigChip(
                        label = "Ekran ${mon.index} (${mon.width}×${mon.height})",
                        selected = sel,
                        onClick = {
                            onUpdateConfig(mon.index, screenState.fps, screenState.quality, screenState.maxWidth)
                        }
                    )
                }
            }
            Spacer(Modifier.width(6.dp))
            Surface(
                onClick = onToggleTouchControl,
                shape = RoundedCornerShape(8.dp),
                color = if (screenState.touchControlEnabled) NyxColors.PrimaryButtonBg else NyxColors.Bg2,
                border = BorderStroke(1.dp, NyxColors.BorderStrong)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.TouchApp,
                        contentDescription = "Dokunmatik Kontrol",
                        tint = if (screenState.touchControlEnabled) NyxColors.PrimaryButtonFg else NyxColors.TextSecondary,
                        modifier = Modifier.size(14.dp)
                    )
                    Text(
                        text = if (screenState.touchControlEnabled) "Dokunmatik" else "Salt İzle",
                        color = if (screenState.touchControlEnabled) NyxColors.PrimaryButtonFg else NyxColors.TextSecondary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium
                    )
                }
            }
            Spacer(Modifier.width(6.dp))
            Surface(
                onClick = onReconnect,
                shape = RoundedCornerShape(8.dp),
                color = NyxColors.Bg2,
                border = BorderStroke(1.dp, NyxColors.BorderSubtle)
            ) {
                Icon(
                    imageVector = Icons.Rounded.Refresh,
                    contentDescription = "Yeniden Bağlan",
                    tint = NyxColors.TextPrimary,
                    modifier = Modifier
                        .padding(6.dp)
                        .size(15.dp)
                )
            }
        }

        // FPS, Quality, Max Width chips
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("FPS:", color = NyxColors.TextMuted, fontSize = 11.sp)
            listOf(15, 30, 60).forEach { f ->
                ConfigChip(
                    label = "$f",
                    selected = screenState.fps == f,
                    onClick = { onUpdateConfig(screenState.activeMonitor, f, screenState.quality, screenState.maxWidth) }
                )
            }

            Spacer(Modifier.width(4.dp))
            Text("Kalite:", color = NyxColors.TextMuted, fontSize = 11.sp)
            listOf(45, 65, 85).forEach { q ->
                ConfigChip(
                    label = "%$q",
                    selected = screenState.quality == q,
                    onClick = { onUpdateConfig(screenState.activeMonitor, screenState.fps, q, screenState.maxWidth) }
                )
            }

            Spacer(Modifier.width(4.dp))
            Text("Çöz:", color = NyxColors.TextMuted, fontSize = 11.sp)
            listOf(960, 1280, 1600, 1920).forEach { w ->
                ConfigChip(
                    label = "${w}p",
                    selected = screenState.maxWidth == w,
                    onClick = { onUpdateConfig(screenState.activeMonitor, screenState.fps, screenState.quality, w) }
                )
            }

            Spacer(Modifier.width(6.dp))
            Text(
                text = if (monitorSource == "agent") "CANLI PC" else "SANAL",
                color = if (monitorSource == "agent") NyxColors.StatusOnline else NyxColors.StatusWarning,
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold
            )
        }
    }
}

@Composable
private fun ConfigChip(
    label: String,
    selected: Boolean,
    onClick: () -> Unit
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(7.dp),
        color = if (selected) NyxColors.PrimaryButtonBg else NyxColors.Bg2,
        border = BorderStroke(1.dp, if (selected) NyxColors.PrimaryButtonBg else NyxColors.BorderSubtle)
    ) {
        Text(
            text = label,
            color = if (selected) NyxColors.PrimaryButtonFg else NyxColors.TextSecondary,
            fontSize = 11.sp,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
            modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp)
        )
    }
}
