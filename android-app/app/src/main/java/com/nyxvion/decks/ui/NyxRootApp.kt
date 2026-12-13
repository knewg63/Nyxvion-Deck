package com.nyxvion.decks.ui

import android.app.Activity
import android.content.res.Configuration
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.DesktopWindows
import androidx.compose.material.icons.rounded.FolderCopy
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.Mouse
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.nyxvion.decks.state.AuthState
import com.nyxvion.decks.state.MainTab
import com.nyxvion.decks.state.NyxConsoleViewModel
import com.nyxvion.decks.ui.components.ConnectionStatusPill
import com.nyxvion.decks.ui.screens.DeckScreen
import com.nyxvion.decks.ui.screens.FilesScreen
import com.nyxvion.decks.ui.screens.MonitorScreen
import com.nyxvion.decks.ui.screens.PairingScreen
import com.nyxvion.decks.ui.screens.SystemScreen
import com.nyxvion.decks.ui.screens.TouchpadScreen
import com.nyxvion.decks.ui.theme.NyxColors
import com.nyxvion.decks.ui.theme.NyxTheme

@Composable
fun NyxRootApp(viewModel: NyxConsoleViewModel) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val lifecycleOwner = LocalLifecycleOwner.current
    val context = LocalContext.current
    val isLandscape = LocalConfiguration.current.orientation == Configuration.ORIENTATION_LANDSCAPE
    val isMonitorFullscreen =
        state.authState == AuthState.AUTHENTICATED &&
            state.selectedTab == MainTab.MONITOR &&
            isLandscape

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> viewModel.setAppForeground(true)
                Lifecycle.Event.ON_PAUSE -> viewModel.setAppForeground(false)
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    // Toggle immersive system bars when Monitor tab enters/exits landscape
    DisposableEffect(isMonitorFullscreen) {
        val activity = context as? Activity
        val window = activity?.window
        if (window != null) {
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            controller.systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (isMonitorFullscreen) {
                controller.hide(WindowInsetsCompat.Type.systemBars())
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars())
            }
        }
        onDispose {
            if (window != null && isMonitorFullscreen) {
                val controller = WindowCompat.getInsetsController(window, window.decorView)
                controller.show(WindowInsetsCompat.Type.systemBars())
            }
        }
    }

    LaunchedEffect(state.snackbarMessage) {
        val msg = state.snackbarMessage
        if (!msg.isNullOrBlank()) {
            snackbarHostState.showSnackbar(msg)
            viewModel.consumeSnackbar()
        }
    }

    NyxTheme {
        when (state.authState) {
            AuthState.CHECKING -> {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(NyxColors.Bg0),
                    contentAlignment = Alignment.Center
                ) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        CircularProgressIndicator(
                            color = NyxColors.TextPrimary,
                            strokeWidth = 2.dp,
                            modifier = Modifier.size(28.dp)
                        )
                        Text(
                            text = "Oturum doğrulanıyor...",
                            color = NyxColors.TextSecondary,
                            fontSize = 13.sp
                        )
                    }
                }
            }

            AuthState.UNAUTHENTICATED -> {
                PairingScreen(
                    defaultDeviceName = viewModel.defaultDeviceName(),
                    isBusy = state.isPairingBusy,
                    errorMessage = state.pairingError,
                    onClearError = viewModel::clearPairingError,
                    onSubmitPairing = viewModel::pairWithRawInput
                )
            }

            AuthState.AUTHENTICATED -> {
                Scaffold(
                    containerColor = NyxColors.Bg0,
                    contentWindowInsets = WindowInsets(0, 0, 0, 0),
                    snackbarHost = {
                        SnackbarHost(hostState = snackbarHostState) { data ->
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = NyxColors.Bg2,
                                border = BorderStroke(1.dp, NyxColors.BorderStrong),
                                modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                            ) {
                                Text(
                                    text = data.visuals.message,
                                    color = NyxColors.TextPrimary,
                                    fontSize = 12.sp,
                                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp)
                                )
                            }
                        }
                    },
                    topBar = {
                        if (!isMonitorFullscreen) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(NyxColors.Bg1)
                                    .statusBarsPadding()
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(48.dp)
                                        .padding(horizontal = 14.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(
                                        text = "NYXVION DECKS",
                                        color = NyxColors.TextPrimary,
                                        fontSize = 14.sp,
                                        fontWeight = FontWeight.Bold,
                                        letterSpacing = 0.8.sp
                                    )
                                    ConnectionStatusPill(
                                        wsState = state.wsState,
                                        agentStatus = state.agentStatus,
                                        fallbackHostname = state.session.agentHostname,
                                        onClick = { viewModel.selectTab(MainTab.SYSTEM) }
                                    )
                                }
                                HorizontalDivider(thickness = 1.dp, color = NyxColors.BorderSubtle)
                            }
                        }
                    },
                    bottomBar = {
                        if (!isMonitorFullscreen) {
                            NyxBottomNavBar(
                                selectedTab = state.selectedTab,
                                onSelectTab = viewModel::selectTab
                            )
                        }
                    }
                ) { innerPadding ->
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(innerPadding)
                            .background(NyxColors.Bg0)
                    ) {
                        when (state.selectedTab) {
                            MainTab.DECK -> DeckScreen(
                                deckStore = state.deckStore,
                                onActivateProfile = viewModel::activateProfile,
                                onCreateProfile = viewModel::createProfile,
                                onUpdateProfileGrid = { pid, r, c ->
                                    viewModel.updateProfileGrid(pid, null, r, c)
                                },
                                onDeleteProfile = viewModel::deleteProfile,
                                onExecuteButton = viewModel::executeDeckButton,
                                onUpsertButton = viewModel::upsertDeckButton,
                                onDeleteButton = viewModel::deleteDeckButton
                            )

                            MainTab.TOUCHPAD -> TouchpadScreen(
                                settings = state.settings,
                                onMouseMove = viewModel::sendMouseMove,
                                onMouseClick = viewModel::sendMouseClick,
                                onMouseDown = viewModel::sendMouseDown,
                                onMouseUp = viewModel::sendMouseUp,
                                onMouseScroll = viewModel::sendMouseScroll,
                                onKeyboardType = viewModel::sendKeyboardType,
                                onKeyboardTap = viewModel::sendKeyboardTap,
                                onKeyboardHotkey = viewModel::sendKeyboardHotkey,
                                onUpdateSettings = viewModel::updateTouchpadSettings
                            )

                            MainTab.MONITOR -> MonitorScreen(
                                screenState = state.screen,
                                monitors = state.monitors,
                                monitorSource = state.monitorSource,
                                registerFrameListener = viewModel::setScreenFrameListener,
                                onUpdateConfig = viewModel::updateScreenConfig,
                                onToggleTouchControl = viewModel::toggleScreenTouchControl,
                                onReconnect = viewModel::reconnectScreenStream,
                                onTouchTap = viewModel::sendScreenTouchTap,
                                onTouchDown = viewModel::sendScreenTouchDown,
                                onTouchMove = viewModel::sendScreenTouchMove,
                                onTouchUp = viewModel::sendScreenTouchUp
                            )

                            MainTab.FILES -> FilesScreen(
                                transfers = state.fileTransfers,
                                wsState = state.wsState,
                                agentStatus = state.agentStatus,
                                fallbackHostname = state.session.agentHostname,
                                onSendFiles = viewModel::sendFiles,
                                onCancelTransfer = viewModel::cancelFileTransfer,
                                onClearFinished = viewModel::clearFinishedTransfers,
                                onShowMessage = viewModel::showMessage
                            )

                            MainTab.SYSTEM -> SystemScreen(
                                audioState = state.audioState,
                                nowPlaying = state.nowPlaying,
                                telemetry = state.telemetry,
                                agentStatus = state.agentStatus,
                                fallbackHostname = state.session.agentHostname,
                                devices = state.devices,
                                currentDeviceId = state.currentDeviceId,
                                onMediaAction = viewModel::sendMediaAction,
                                onVolumeChange = viewModel::setVolumeLevel,
                                onStepVolume = viewModel::stepVolume,
                                onToggleMute = viewModel::toggleMute,
                                onTickHaptic = { viewModel.haptics.tick() },
                                onExecutePower = viewModel::executePower,
                                onSwitchPc = viewModel::switchPc,
                                onRevokeDevice = viewModel::revokeDevice,
                                onLogout = viewModel::logout
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun NyxBottomNavBar(
    selectedTab: MainTab,
    onSelectTab: (MainTab) -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(NyxColors.Bg1)
            .navigationBarsPadding()
    ) {
        HorizontalDivider(thickness = 1.dp, color = NyxColors.BorderSubtle)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(60.dp)
                .padding(horizontal = 8.dp),
            horizontalArrangement = Arrangement.SpaceEvenly,
            verticalAlignment = Alignment.CenterVertically
        ) {
            NavItem(
                label = MainTab.DECK.title,
                icon = Icons.Rounded.GridView,
                selected = selectedTab == MainTab.DECK,
                onClick = { onSelectTab(MainTab.DECK) },
                modifier = Modifier.weight(1f)
            )
            NavItem(
                label = MainTab.TOUCHPAD.title,
                icon = Icons.Rounded.Mouse,
                selected = selectedTab == MainTab.TOUCHPAD,
                onClick = { onSelectTab(MainTab.TOUCHPAD) },
                modifier = Modifier.weight(1f)
            )
            NavItem(
                label = MainTab.MONITOR.title,
                icon = Icons.Rounded.DesktopWindows,
                selected = selectedTab == MainTab.MONITOR,
                onClick = { onSelectTab(MainTab.MONITOR) },
                modifier = Modifier.weight(1f)
            )
            NavItem(
                label = MainTab.FILES.title,
                icon = Icons.Rounded.FolderCopy,
                selected = selectedTab == MainTab.FILES,
                onClick = { onSelectTab(MainTab.FILES) },
                modifier = Modifier.weight(1f)
            )
            NavItem(
                label = MainTab.SYSTEM.title,
                icon = Icons.Rounded.Tune,
                selected = selectedTab == MainTab.SYSTEM,
                onClick = { onSelectTab(MainTab.SYSTEM) },
                modifier = Modifier.weight(1f)
            )
        }
    }
}

@Composable
private fun NavItem(
    label: String,
    icon: ImageVector,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .padding(horizontal = 4.dp, vertical = 6.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(if (selected) NyxColors.Bg2 else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(vertical = 6.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Icon(
                imageVector = icon,
                contentDescription = label,
                tint = if (selected) NyxColors.TextPrimary else NyxColors.TextMuted,
                modifier = Modifier.size(19.dp)
            )
            Text(
                text = label,
                color = if (selected) NyxColors.TextPrimary else NyxColors.TextMuted,
                fontSize = 10.sp,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium
            )
        }
    }
}
