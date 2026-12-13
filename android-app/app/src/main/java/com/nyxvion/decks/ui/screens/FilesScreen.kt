package com.nyxvion.decks.ui.screens

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.Cancel
import androidx.compose.material.icons.rounded.CleaningServices
import androidx.compose.material.icons.rounded.FolderOpen
import androidx.compose.material.icons.rounded.UploadFile
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.nyxvion.decks.data.files.FileTransferSanitizer
import com.nyxvion.decks.data.model.AgentStatus
import com.nyxvion.decks.data.model.FileTransferItem
import com.nyxvion.decks.data.model.TransferDirection
import com.nyxvion.decks.data.model.TransferStatus
import com.nyxvion.decks.data.network.SocketConnectionState
import com.nyxvion.decks.ui.components.HairlineCard
import com.nyxvion.decks.ui.theme.NyxColors

@Composable
fun FilesScreen(
    transfers: List<FileTransferItem>,
    wsState: SocketConnectionState,
    agentStatus: AgentStatus,
    fallbackHostname: String?,
    onSendFiles: (List<Uri>) -> Unit,
    onCancelTransfer: (String) -> Unit,
    onClearFinished: () -> Unit,
    onShowMessage: (String) -> Unit
) {
    val context = LocalContext.current

    // On Android 7-9 (API <= 28), request legacy Downloads write permission if not yet granted
    val storagePermLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { }

    LaunchedEffect(Unit) {
        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.WRITE_EXTERNAL_STORAGE
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                storagePermLauncher.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
            }
        }
    }

    val pickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        if (uris.isNotEmpty()) {
            onSendFiles(uris)
        }
    }

    val canSend = wsState == SocketConnectionState.CONNECTED && agentStatus.connected
    val hasFinished = transfers.any { it.status != TransferStatus.TRANSFERRING }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(NyxColors.Bg0)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        HairlineCard(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "PC ↔ MOBİL DOSYA AKTARIMI",
                        color = NyxColors.TextMuted,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 0.8.sp
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = agentStatus.hostname ?: fallbackHostname ?: "PC Konsolu",
                        color = NyxColors.TextPrimary,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "İndirilenler: Downloads / Nyxvion Decks • Maks. 64 MB",
                        color = NyxColors.TextSecondary,
                        fontSize = 11.sp
                    )
                }

                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = NyxColors.Bg1,
                    border = BorderStroke(1.dp, NyxColors.BorderSubtle)
                ) {
                    Text(
                        text = "48 KB",
                        color = NyxColors.TextSecondary,
                        fontFamily = FontFamily.Monospace,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp)
                    )
                }
            }

            Spacer(Modifier.height(12.dp))

            Button(
                onClick = { pickerLauncher.launch(arrayOf("*/*")) },
                enabled = canSend,
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = NyxColors.PrimaryButtonBg,
                    contentColor = NyxColors.PrimaryButtonFg,
                    disabledContainerColor = NyxColors.Bg3,
                    disabledContentColor = NyxColors.TextMuted
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(46.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.UploadFile,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = if (canSend) "Dosya Seç ve PC'ye Gönder" else "PC Bağlantısı Bekleniyor",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "AKTARIM GEÇMİŞİ (${transfers.size})",
                color = NyxColors.TextMuted,
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 0.8.sp
            )
            if (hasFinished) {
                Surface(
                    onClick = onClearFinished,
                    shape = RoundedCornerShape(8.dp),
                    color = NyxColors.Bg1,
                    border = BorderStroke(1.dp, NyxColors.BorderSubtle)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.CleaningServices,
                            contentDescription = null,
                            tint = NyxColors.TextSecondary,
                            modifier = Modifier.size(13.dp)
                        )
                        Text("Temizle", color = NyxColors.TextSecondary, fontSize = 11.sp)
                    }
                }
            }
        }

        if (transfers.isEmpty()) {
            HairlineCard(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
                containerColor = NyxColors.Bg1
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f),
                    contentAlignment = Alignment.Center
                ) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.FolderOpen,
                            contentDescription = null,
                            tint = NyxColors.TextMuted,
                            modifier = Modifier.size(28.dp)
                        )
                        Text(
                            text = "Henüz dosya aktarımı yok",
                            color = NyxColors.TextSecondary,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium
                        )
                        Text(
                            text = "Telefondan dosya seçebilir veya PC uygulamasından dosya gönderebilirsiniz.",
                            color = NyxColors.TextMuted,
                            fontSize = 11.sp
                        )
                    }
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
                contentPadding = PaddingValues(bottom = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(transfers, key = { it.id }) { item ->
                    TransferItemCard(
                        item = item,
                        onCancel = { onCancelTransfer(item.id) },
                        onOpen = {
                            val uriStr = item.contentUriString ?: return@TransferItemCard
                            runCatching {
                                val intent = Intent(Intent.ACTION_VIEW).apply {
                                    setDataAndType(
                                        Uri.parse(uriStr),
                                        item.mimeType ?: "*/*"
                                    )
                                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                }
                                context.startActivity(Intent.createChooser(intent, "Dosyayı Aç"))
                            }.onFailure {
                                onShowMessage("Bu dosya türünü açabilecek uygulama bulunamadı.")
                            }
                        }
                    )
                }
            }
        }
    }
}

@Composable
private fun TransferItemCard(
    item: FileTransferItem,
    onCancel: () -> Unit,
    onOpen: () -> Unit
) {
    val isReceiving = item.direction == TransferDirection.RECEIVE
    val statusColor = when (item.status) {
        TransferStatus.TRANSFERRING -> NyxColors.StatusConnecting
        TransferStatus.COMPLETED -> NyxColors.StatusOnline
        TransferStatus.ERROR -> NyxColors.StatusDanger
        TransferStatus.CANCELED -> NyxColors.TextMuted
    }
    val statusLabel = when (item.status) {
        TransferStatus.TRANSFERRING -> "%${item.percent}"
        TransferStatus.COMPLETED -> "Tamamlandı"
        TransferStatus.ERROR -> "Hata"
        TransferStatus.CANCELED -> "İptal"
    }

    HairlineCard(
        modifier = Modifier.fillMaxWidth(),
        containerColor = NyxColors.Bg2,
        borderColor = if (item.status == TransferStatus.TRANSFERRING) NyxColors.BorderStrong else NyxColors.BorderSubtle,
        contentPadding = 12.dp
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.weight(1f)
            ) {
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = NyxColors.Bg1,
                    border = BorderStroke(1.dp, NyxColors.BorderSubtle)
                ) {
                    Icon(
                        imageVector = if (isReceiving) Icons.Rounded.ArrowDownward else Icons.Rounded.ArrowUpward,
                        contentDescription = null,
                        tint = NyxColors.TextPrimary,
                        modifier = Modifier
                            .padding(7.dp)
                            .size(16.dp)
                    )
                }

                Spacer(Modifier.width(10.dp))

                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = item.name,
                        color = NyxColors.TextPrimary,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = buildString {
                            append(if (isReceiving) "PC → Telefon" else "Telefon → PC")
                            append(" • ")
                            if (item.status == TransferStatus.TRANSFERRING) {
                                append(FileTransferSanitizer.formatBytes(item.transferredBytes))
                                append(" / ")
                            }
                            append(FileTransferSanitizer.formatBytes(item.sizeBytes))
                        },
                        color = NyxColors.TextSecondary,
                        fontSize = 11.sp
                    )
                }
            }

            Spacer(Modifier.width(8.dp))

            Text(
                text = statusLabel,
                color = statusColor,
                fontFamily = FontFamily.Monospace,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold
            )
        }

        if (item.status == TransferStatus.TRANSFERRING) {
            Spacer(Modifier.height(8.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                LinearProgressIndicator(
                    progress = { (item.percent / 100f).coerceIn(0f, 1f) },
                    color = NyxColors.PrimaryButtonBg,
                    trackColor = NyxColors.Bg3,
                    modifier = Modifier
                        .weight(1f)
                        .height(5.dp)
                        .clip(RoundedCornerShape(3.dp))
                )
                if (item.direction == TransferDirection.SEND) {
                    Surface(
                        onClick = onCancel,
                        shape = RoundedCornerShape(7.dp),
                        color = NyxColors.Bg1,
                        border = BorderStroke(1.dp, NyxColors.BorderSubtle)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Cancel,
                                contentDescription = "İptal",
                                tint = NyxColors.TextSecondary,
                                modifier = Modifier.size(13.dp)
                            )
                            Text("İptal", color = NyxColors.TextSecondary, fontSize = 10.sp)
                        }
                    }
                }
            }
        }

        if (!item.errorMessage.isNullOrBlank()) {
            Spacer(Modifier.height(6.dp))
            Text(
                text = item.errorMessage,
                color = NyxColors.StatusDanger,
                fontSize = 11.sp
            )
        }

        if (item.status == TransferStatus.COMPLETED && isReceiving && !item.contentUriString.isNullOrBlank()) {
            Spacer(Modifier.height(8.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = item.savedLocationLabel,
                    color = NyxColors.TextMuted,
                    fontSize = 10.sp
                )
                Surface(
                    onClick = onOpen,
                    shape = RoundedCornerShape(8.dp),
                    color = NyxColors.Bg1,
                    border = BorderStroke(1.dp, NyxColors.BorderStrong)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Rounded.OpenInNew,
                            contentDescription = "Aç",
                            tint = NyxColors.TextPrimary,
                            modifier = Modifier.size(13.dp)
                        )
                        Text("Aç", color = NyxColors.TextPrimary, fontSize = 11.sp, fontWeight = FontWeight.Medium)
                    }
                }
            }
        }
    }
}
