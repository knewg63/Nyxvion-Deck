package com.nyxvion.decks.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.nyxvion.decks.data.model.DeckAction
import com.nyxvion.decks.data.model.DeckButton
import com.nyxvion.decks.ui.components.DeckIconMapper
import com.nyxvion.decks.ui.theme.NyxColors

private val ACTION_TYPES = listOf(
    "hotkey" to "Kısayol",
    "text" to "Metin",
    "url" to "Web URL",
    "app" to "Uygulama",
    "sound" to "Ses Dosyası",
    "obs" to "OBS Sahne"
)

@Composable
fun DeckButtonEditorDialog(
    slot: Int,
    existing: DeckButton?,
    onSave: (buttonId: String?, slot: Int, label: String, icon: String, action: DeckAction) -> Unit,
    onDelete: (buttonId: String) -> Unit,
    onDismiss: () -> Unit
) {
    var label by remember { mutableStateOf(existing?.label.orEmpty()) }
    var icon by remember { mutableStateOf(existing?.icon ?: "zap") }
    var actionType by remember {
        mutableStateOf(
            existing?.action?.type?.takeIf { t -> ACTION_TYPES.any { it.first == t } } ?: "hotkey"
        )
    }
    var keysText by remember {
        mutableStateOf(existing?.action?.keys?.joinToString(" + ").orEmpty())
    }
    var targetText by remember {
        mutableStateOf(
            when (existing?.action?.type) {
                "text" -> existing.action.text.orEmpty()
                "obs" -> existing.action.scene_name ?: existing.action.target.orEmpty()
                else -> existing?.action?.target.orEmpty()
            }
        )
    }
    var obsUrl by remember { mutableStateOf(existing?.action?.obs_url ?: "ws://127.0.0.1:4455") }
    var obsPassword by remember { mutableStateOf(existing?.action?.obs_password.orEmpty()) }
    var errorText by remember { mutableStateOf<String?>(null) }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 24.dp),
            shape = RoundedCornerShape(16.dp),
            color = NyxColors.Bg1,
            border = BorderStroke(1.dp, NyxColors.BorderStrong)
        ) {
            Column(
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(18.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = if (existing == null) "Slot #${slot + 1} · Yeni Tuş" else "Slot #${slot + 1} · Tuşu Düzenle",
                        color = NyxColors.TextPrimary,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    IconButton(onClick = onDismiss) {
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = "Kapat",
                            tint = NyxColors.TextSecondary
                        )
                    }
                }

                Spacer(Modifier.height(10.dp))

                OutlinedTextField(
                    value = label,
                    onValueChange = { label = it.take(32); errorText = null },
                    label = { Text("Tuş Başlığı") },
                    singleLine = true,
                    colors = editorFieldColors(),
                    modifier = Modifier.fillMaxWidth()
                )

                Spacer(Modifier.height(12.dp))
                Text("İKON SEÇİMİ", color = NyxColors.TextMuted, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.height(8.dp))

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    DeckIconMapper.availableIcons.forEach { (key, title) ->
                        val selected = icon == key
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (selected) NyxColors.PrimaryButtonBg else NyxColors.Bg2)
                                .border(
                                    1.dp,
                                    if (selected) NyxColors.PrimaryButtonBg else NyxColors.BorderSubtle,
                                    RoundedCornerShape(10.dp)
                                )
                                .clickable { icon = key }
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Icon(
                                    imageVector = DeckIconMapper.resolve(key),
                                    contentDescription = title,
                                    tint = if (selected) NyxColors.PrimaryButtonFg else NyxColors.TextPrimary,
                                    modifier = Modifier.size(18.dp)
                                )
                                Spacer(Modifier.height(3.dp))
                                Text(
                                    text = title,
                                    color = if (selected) NyxColors.PrimaryButtonFg else NyxColors.TextSecondary,
                                    fontSize = 10.sp
                                )
                            }
                        }
                    }
                }

                Spacer(Modifier.height(14.dp))
                Text("GÖREV TÜRÜ", color = NyxColors.TextMuted, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.height(6.dp))

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    ACTION_TYPES.forEach { (typeKey, typeLabel) ->
                        val selected = actionType == typeKey
                        FilterChip(
                            selected = selected,
                            onClick = { actionType = typeKey; errorText = null },
                            label = { Text(typeLabel, fontSize = 12.sp) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = NyxColors.PrimaryButtonBg,
                                selectedLabelColor = NyxColors.PrimaryButtonFg,
                                containerColor = NyxColors.Bg2,
                                labelColor = NyxColors.TextSecondary
                            ),
                            border = FilterChipDefaults.filterChipBorder(
                                enabled = true,
                                selected = selected,
                                borderColor = NyxColors.BorderSubtle,
                                selectedBorderColor = NyxColors.PrimaryButtonBg
                            )
                        )
                    }
                }

                Spacer(Modifier.height(10.dp))

                when (actionType) {
                    "hotkey" -> {
                        OutlinedTextField(
                            value = keysText,
                            onValueChange = { keysText = it; errorText = null },
                            label = { Text("Tuş Kombinasyonu (ör: ctrl + shift + s)") },
                            singleLine = true,
                            colors = editorFieldColors(),
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(Modifier.height(6.dp))
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            listOf("ctrl + c", "ctrl + v", "alt + tab", "win + d", "win + shift + s", "ctrl + shift + esc")
                                .forEach { preset ->
                                    Surface(
                                        onClick = { keysText = preset },
                                        shape = RoundedCornerShape(8.dp),
                                        color = NyxColors.Bg2,
                                        border = BorderStroke(1.dp, NyxColors.BorderSubtle)
                                    ) {
                                        Text(
                                            text = preset.uppercase(),
                                            color = NyxColors.TextSecondary,
                                            fontSize = 10.sp,
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp)
                                        )
                                    }
                                }
                        }
                    }

                    "text" -> {
                        OutlinedTextField(
                            value = targetText,
                            onValueChange = { targetText = it; errorText = null },
                            label = { Text("Yazdırılacak Metin") },
                            minLines = 2,
                            maxLines = 4,
                            colors = editorFieldColors(),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }

                    "url" -> {
                        OutlinedTextField(
                            value = targetText,
                            onValueChange = { targetText = it; errorText = null },
                            label = { Text("HTTP / HTTPS Adresi (ör: https://github.com)") },
                            singleLine = true,
                            colors = editorFieldColors(),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }

                    "app" -> {
                        OutlinedTextField(
                            value = targetText,
                            onValueChange = { targetText = it; errorText = null },
                            label = { Text("Uygulama Yolu veya Komutu (ör: notepad.exe)") },
                            singleLine = true,
                            colors = editorFieldColors(),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }

                    "sound" -> {
                        OutlinedTextField(
                            value = targetText,
                            onValueChange = { targetText = it; errorText = null },
                            label = { Text("WAV Ses Dosyası Yolu") },
                            singleLine = true,
                            colors = editorFieldColors(),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }

                    "obs" -> {
                        OutlinedTextField(
                            value = targetText,
                            onValueChange = { targetText = it; errorText = null },
                            label = { Text("OBS Sahne Adı") },
                            singleLine = true,
                            colors = editorFieldColors(),
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(Modifier.height(8.dp))
                        OutlinedTextField(
                            value = obsUrl,
                            onValueChange = { obsUrl = it },
                            label = { Text("OBS WebSocket URL") },
                            singleLine = true,
                            colors = editorFieldColors(),
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(Modifier.height(8.dp))
                        OutlinedTextField(
                            value = obsPassword,
                            onValueChange = { obsPassword = it },
                            label = { Text("OBS Şifresi (İsteğe Bağlı)") },
                            singleLine = true,
                            colors = editorFieldColors(),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                }

                if (!errorText.isNullOrBlank()) {
                    Spacer(Modifier.height(10.dp))
                    Text(text = errorText!!, color = NyxColors.StatusDanger, fontSize = 12.sp)
                }

                Spacer(Modifier.height(16.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    if (existing != null) {
                        OutlinedButton(
                            onClick = { onDelete(existing.id) },
                            border = BorderStroke(1.dp, NyxColors.StatusDanger.copy(alpha = 0.5f)),
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.DeleteOutline,
                                contentDescription = "Sil",
                                tint = NyxColors.StatusDanger,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(Modifier.width(4.dp))
                            Text("Sil", color = NyxColors.StatusDanger, fontSize = 12.sp)
                        }
                    }

                    Button(
                        onClick = {
                            val cleanLabel = label.trim()
                            if (cleanLabel.isEmpty()) {
                                errorText = "Tuş başlığı boş olamaz."
                                return@Button
                            }
                            val builtAction = when (actionType) {
                                "hotkey" -> {
                                    val keys = keysText.split("+", ",", " ")
                                        .map { it.trim().lowercase() }
                                        .filter { it.isNotEmpty() }
                                    if (keys.isEmpty()) {
                                        errorText = "En az bir tuş girin (ör: ctrl + c)."
                                        return@Button
                                    }
                                    DeckAction(type = "hotkey", keys = keys)
                                }
                                "text" -> {
                                    if (targetText.isEmpty()) {
                                        errorText = "Metin alanı boş olamaz."
                                        return@Button
                                    }
                                    DeckAction(type = "text", text = targetText)
                                }
                                "url" -> {
                                    val t = targetText.trim()
                                    if (!t.startsWith("http://") && !t.startsWith("https://")) {
                                        errorText = "Geçerli bir http:// veya https:// adresi girin."
                                        return@Button
                                    }
                                    DeckAction(type = "url", target = t)
                                }
                                "obs" -> {
                                    val scene = targetText.trim()
                                    if (scene.isEmpty()) {
                                        errorText = "OBS sahne adı zorunludur."
                                        return@Button
                                    }
                                    DeckAction(
                                        type = "obs",
                                        scene_name = scene,
                                        target = scene,
                                        obs_url = obsUrl.trim().ifEmpty { "ws://127.0.0.1:4455" },
                                        obs_password = obsPassword.takeIf { it.isNotEmpty() }
                                    )
                                }
                                else -> {
                                    val t = targetText.trim()
                                    if (t.isEmpty()) {
                                        errorText = "Hedef yolu zorunludur."
                                        return@Button
                                    }
                                    DeckAction(type = actionType, target = t)
                                }
                            }
                            onSave(existing?.id, slot, cleanLabel, icon, builtAction)
                        },
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = NyxColors.PrimaryButtonBg,
                            contentColor = NyxColors.PrimaryButtonFg
                        ),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Kaydet", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                    }
                }
            }
        }
    }
}

@Composable
private fun editorFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedBorderColor = NyxColors.TextPrimary,
    unfocusedBorderColor = NyxColors.BorderStrong,
    focusedTextColor = NyxColors.TextPrimary,
    unfocusedTextColor = NyxColors.TextPrimary,
    focusedLabelColor = NyxColors.TextSecondary,
    unfocusedLabelColor = NyxColors.TextMuted,
    cursorColor = NyxColors.TextPrimary
)
