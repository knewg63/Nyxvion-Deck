package com.nyxvion.decks.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Computer
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.nyxvion.decks.ui.theme.NyxColors

@Composable
fun SwitchPcDialog(
    onSwitchInput: (rawInput: String, onDone: (Boolean, String?) -> Unit) -> Unit,
    onDismiss: () -> Unit
) {
    var pin by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var showQr by remember { mutableStateOf(false) }

    if (showQr) {
        QrScannerDialog(
            onQrScanned = { raw ->
                showQr = false
                busy = true
                error = null
                onSwitchInput(raw) { ok, err ->
                    busy = false
                    if (ok) onDismiss() else error = err
                }
            },
            onDismiss = { showQr = false }
        )
    }

    Dialog(onDismissRequest = { if (!busy) onDismiss() }) {
        Surface(
            shape = RoundedCornerShape(14.dp),
            color = NyxColors.Bg1,
            border = BorderStroke(1.dp, NyxColors.BorderStrong)
        ) {
            Column(modifier = Modifier.padding(18.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            imageVector = Icons.Rounded.Computer,
                            contentDescription = null,
                            tint = NyxColors.TextPrimary,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = "Başka PC'ye Geç",
                            color = NyxColors.TextPrimary,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                    IconButton(onClick = onDismiss, enabled = !busy) {
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = "Kapat",
                            tint = NyxColors.TextSecondary
                        )
                    }
                }

                Spacer(Modifier.height(6.dp))
                Text(
                    text = "Hedef bilgisayardaki NyxvionDecks.exe penceresinden 6 haneli PIN girin veya QR okutun.",
                    color = NyxColors.TextSecondary,
                    fontSize = 12.sp
                )
                Spacer(Modifier.height(14.dp))

                OutlinedTextField(
                    value = pin,
                    onValueChange = { input ->
                        val digits = input.filter { it.isDigit() }.take(6)
                        pin = digits
                        error = null
                    },
                    label = { Text("6 Haneli PC PIN") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = NyxColors.TextPrimary,
                        unfocusedBorderColor = NyxColors.BorderStrong,
                        focusedTextColor = NyxColors.TextPrimary,
                        unfocusedTextColor = NyxColors.TextPrimary,
                        focusedLabelColor = NyxColors.TextSecondary,
                        unfocusedLabelColor = NyxColors.TextMuted,
                        cursorColor = NyxColors.TextPrimary
                    ),
                    modifier = Modifier.fillMaxWidth()
                )

                if (!error.isNullOrBlank()) {
                    Spacer(Modifier.height(8.dp))
                    Text(text = error!!, color = NyxColors.StatusDanger, fontSize = 12.sp)
                }

                Spacer(Modifier.height(14.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedButton(
                        onClick = { showQr = true },
                        enabled = !busy,
                        border = BorderStroke(1.dp, NyxColors.BorderStrong),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.QrCodeScanner,
                            contentDescription = null,
                            tint = NyxColors.TextPrimary,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text("QR Tara", color = NyxColors.TextPrimary, fontSize = 12.sp)
                    }

                    Button(
                        onClick = {
                            busy = true
                            error = null
                            onSwitchInput(pin) { ok, err ->
                                busy = false
                                if (ok) onDismiss() else error = err
                            }
                        },
                        enabled = !busy && pin.length == 6,
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = NyxColors.PrimaryButtonBg,
                            contentColor = NyxColors.PrimaryButtonFg,
                            disabledContainerColor = NyxColors.Bg3,
                            disabledContentColor = NyxColors.TextMuted
                        ),
                        modifier = Modifier.weight(1f)
                    ) {
                        if (busy) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(16.dp),
                                strokeWidth = 2.dp,
                                color = NyxColors.PrimaryButtonFg
                            )
                        } else {
                            Text("Bağlan", fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                        }
                    }
                }
            }
        }
    }
}
