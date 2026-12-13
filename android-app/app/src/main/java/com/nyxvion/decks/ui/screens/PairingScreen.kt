package com.nyxvion.decks.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nyxvion.decks.ui.components.HairlineCard
import com.nyxvion.decks.ui.components.QrScannerDialog
import com.nyxvion.decks.ui.theme.NyxColors

@Composable
fun PairingScreen(
    defaultDeviceName: String,
    isBusy: Boolean,
    errorMessage: String?,
    onClearError: () -> Unit,
    onSubmitPairing: (rawInput: String, deviceName: String) -> Unit
) {
    var pin by remember { mutableStateOf("") }
    var deviceName by remember { mutableStateOf(defaultDeviceName) }
    var showQrScanner by remember { mutableStateOf(false) }
    val pinFocusRequester = remember { FocusRequester() }

    if (showQrScanner) {
        QrScannerDialog(
            onQrScanned = { raw ->
                showQrScanner = false
                onSubmitPairing(raw, deviceName)
            },
            onDismiss = { showQrScanner = false }
        )
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(NyxColors.Bg0)
            .systemBarsPadding()
            .imePadding()
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            // Hardware brand emblem
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = NyxColors.Bg2,
                border = BorderStroke(1.dp, NyxColors.BorderStrong)
            ) {
                Box(
                    modifier = Modifier.size(54.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Rounded.GridView,
                        contentDescription = null,
                        tint = NyxColors.TextPrimary,
                        modifier = Modifier.size(26.dp)
                    )
                }
            }

            Spacer(Modifier.height(16.dp))
            Text(
                text = "NYXVION DECKS",
                color = NyxColors.TextPrimary,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 1.2.sp
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = "PC konsolunuza düşük gecikmeli bağlantı kurun",
                color = NyxColors.TextSecondary,
                fontSize = 13.sp,
                textAlign = TextAlign.Center
            )

            Spacer(Modifier.height(26.dp))

            // QR scan card
            Surface(
                onClick = { if (!isBusy) showQrScanner = true },
                shape = RoundedCornerShape(14.dp),
                color = NyxColors.Bg2,
                border = BorderStroke(1.dp, NyxColors.BorderStrong),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(42.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(NyxColors.Bg3)
                                .border(1.dp, NyxColors.BorderSubtle, RoundedCornerShape(10.dp)),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.QrCodeScanner,
                                contentDescription = "QR Okut",
                                tint = NyxColors.TextPrimary,
                                modifier = Modifier.size(22.dp)
                            )
                        }
                        Spacer(Modifier.width(14.dp))
                        Column {
                            Text(
                                text = "QR Kod ile Hızlı Eşleştir",
                                color = NyxColors.TextPrimary,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                text = "NyxvionDecks.exe penceresindeki QR kodu okut",
                                color = NyxColors.TextMuted,
                                fontSize = 12.sp
                            )
                        }
                    }
                    Text(
                        text = "TARA",
                        color = NyxColors.TextPrimary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 0.8.sp
                    )
                }
            }

            Spacer(Modifier.height(16.dp))

            // 6-box PIN card
            HairlineCard(
                modifier = Modifier.fillMaxWidth(),
                containerColor = NyxColors.Bg1,
                borderColor = NyxColors.BorderSubtle,
                cornerRadius = 14.dp,
                contentPadding = 16.dp
            ) {
                Text(
                    text = "6 HANELİ EŞLEŞTİRME KODU",
                    color = NyxColors.TextMuted,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = 0.8.sp
                )
                Spacer(Modifier.height(12.dp))

                PinSixBoxInput(
                    pin = pin,
                    enabled = !isBusy,
                    focusRequester = pinFocusRequester,
                    onPinChanged = { next ->
                        pin = next
                        onClearError()
                        if (next.length == 6) {
                            onSubmitPairing(next, deviceName)
                        }
                    },
                    onSubmit = {
                        if (pin.length == 6) onSubmitPairing(pin, deviceName)
                    }
                )

                Spacer(Modifier.height(16.dp))

                OutlinedTextField(
                    value = deviceName,
                    onValueChange = { deviceName = it.take(40) },
                    enabled = !isBusy,
                    singleLine = true,
                    label = { Text("Cihaz Adı") },
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = NyxColors.BorderStrong,
                        unfocusedBorderColor = NyxColors.BorderSubtle,
                        focusedTextColor = NyxColors.TextPrimary,
                        unfocusedTextColor = NyxColors.TextPrimary,
                        focusedLabelColor = NyxColors.TextSecondary,
                        unfocusedLabelColor = NyxColors.TextMuted,
                        cursorColor = NyxColors.TextPrimary
                    ),
                    modifier = Modifier.fillMaxWidth()
                )

                if (!errorMessage.isNullOrBlank()) {
                    Spacer(Modifier.height(12.dp))
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = NyxColors.StatusDanger.copy(alpha = 0.12f),
                        border = BorderStroke(1.dp, NyxColors.StatusDanger.copy(alpha = 0.4f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.ErrorOutline,
                                contentDescription = null,
                                tint = NyxColors.StatusDanger,
                                modifier = Modifier.size(16.dp)
                            )
                            Text(
                                text = errorMessage,
                                color = NyxColors.TextPrimary,
                                fontSize = 12.sp
                            )
                        }
                    }
                }

                Spacer(Modifier.height(16.dp))

                Button(
                    onClick = { onSubmitPairing(pin, deviceName) },
                    enabled = !isBusy && pin.length == 6,
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = NyxColors.PrimaryButtonBg,
                        contentColor = NyxColors.PrimaryButtonFg,
                        disabledContainerColor = NyxColors.Bg3,
                        disabledContentColor = NyxColors.TextMuted
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                ) {
                    if (isBusy) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = NyxColors.PrimaryButtonFg
                        )
                        Spacer(Modifier.width(10.dp))
                        Text("Bağlanılıyor...", fontWeight = FontWeight.SemiBold)
                    } else {
                        Text("Eşleştir ve Bağlan", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                    }
                }
            }

            Spacer(Modifier.height(18.dp))
            Text(
                text = "Sunucu: deck.nyxvion.com • JWT 12 saat şifreli oturum",
                color = NyxColors.TextMuted,
                fontSize = 11.sp
            )
        }
    }
}

@Composable
private fun PinSixBoxInput(
    pin: String,
    enabled: Boolean,
    focusRequester: FocusRequester,
    onPinChanged: (String) -> Unit,
    onSubmit: () -> Unit
) {
    BasicTextField(
        value = pin,
        onValueChange = { raw ->
            val filtered = raw.filter { it.isDigit() }.take(6)
            onPinChanged(filtered)
        },
        enabled = enabled,
        keyboardOptions = KeyboardOptions(
            keyboardType = KeyboardType.NumberPassword,
            imeAction = ImeAction.Done
        ),
        keyboardActions = KeyboardActions(onDone = { onSubmit() }),
        cursorBrush = SolidColor(NyxColors.TextPrimary),
        textStyle = TextStyle(color = NyxColors.TextPrimary),
        modifier = Modifier
            .fillMaxWidth()
            .focusRequester(focusRequester),
        decorationBox = {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(enabled = enabled) { focusRequester.requestFocus() },
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                for (index in 0 until 6) {
                    val ch = pin.getOrNull(index)?.toString() ?: ""
                    val isCurrent = index == pin.length && enabled
                    val isFilled = ch.isNotEmpty()
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .height(54.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (isFilled) NyxColors.Bg3 else NyxColors.Bg2)
                            .border(
                                width = 1.dp,
                                color = when {
                                    isCurrent -> NyxColors.TextPrimary
                                    isFilled -> NyxColors.BorderStrong
                                    else -> NyxColors.BorderSubtle
                                },
                                shape = RoundedCornerShape(10.dp)
                            ),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = if (isFilled) ch else "•",
                            color = if (isFilled) NyxColors.TextPrimary else NyxColors.TextMuted,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 20.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
        }
    )
}
