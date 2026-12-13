package com.nyxvion.decks.ui.screens

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.GridOn
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nyxvion.decks.data.model.DeckAction
import com.nyxvion.decks.data.model.DeckButton
import com.nyxvion.decks.data.model.DeckProfile
import com.nyxvion.decks.data.model.DeckStore
import com.nyxvion.decks.ui.components.DeckIconMapper
import com.nyxvion.decks.ui.theme.NyxColors

@Composable
fun DeckScreen(
    deckStore: DeckStore,
    onActivateProfile: (String) -> Unit,
    onCreateProfile: (name: String, rows: Int, cols: Int) -> Unit,
    onUpdateProfileGrid: (profileId: String, rows: Int, cols: Int) -> Unit,
    onDeleteProfile: (String) -> Unit,
    onExecuteButton: (profileId: String, button: DeckButton) -> Unit,
    onUpsertButton: (profileId: String, buttonId: String?, slot: Int, label: String, icon: String, action: DeckAction) -> Unit,
    onDeleteButton: (profileId: String, buttonId: String) -> Unit
) {
    val activeProfile: DeckProfile = deckStore.profiles[deckStore.active_profile]
        ?: deckStore.profiles.values.firstOrNull()
        ?: DeckProfile()

    var editMode by remember { mutableStateOf(false) }
    var editingSlot by remember { mutableStateOf<Int?>(null) }
    var showCreateProfile by remember { mutableStateOf(false) }
    var showGridMenu by remember { mutableStateOf(false) }

    editingSlot?.let { slot ->
        val existing = activeProfile.buttons.firstOrNull { it.slot == slot }
        DeckButtonEditorDialog(
            slot = slot,
            existing = existing,
            onSave = { buttonId, s, label, icon, action ->
                onUpsertButton(activeProfile.id, buttonId, s, label, icon, action)
                editingSlot = null
            },
            onDelete = { buttonId ->
                onDeleteButton(activeProfile.id, buttonId)
                editingSlot = null
            },
            onDismiss = { editingSlot = null }
        )
    }

    if (showCreateProfile) {
        CreateProfileDialog(
            onCreate = { name, r, c ->
                onCreateProfile(name, r, c)
                showCreateProfile = false
            },
            onDismiss = { showCreateProfile = false }
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(NyxColors.Bg0)
    ) {
        // Profile selector bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                modifier = Modifier
                    .weight(1f)
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                deckStore.profiles.values.forEach { profile ->
                    val isActive = profile.id == activeProfile.id
                    Surface(
                        onClick = { onActivateProfile(profile.id) },
                        shape = RoundedCornerShape(9.dp),
                        color = if (isActive) NyxColors.Bg2 else Color.Transparent,
                        border = BorderStroke(
                            1.dp,
                            if (isActive) NyxColors.BorderStrong else NyxColors.BorderSubtle
                        )
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(6.dp)
                                    .clip(CircleShape)
                                    .background(if (isActive) NyxColors.StatusOnline else NyxColors.TextMuted)
                            )
                            Text(
                                text = profile.name,
                                color = if (isActive) NyxColors.TextPrimary else NyxColors.TextSecondary,
                                fontSize = 12.sp,
                                fontWeight = if (isActive) FontWeight.SemiBold else FontWeight.Medium,
                                maxLines = 1
                            )
                        }
                    }
                }

                Surface(
                    onClick = { showCreateProfile = true },
                    shape = RoundedCornerShape(9.dp),
                    color = NyxColors.Bg1,
                    border = BorderStroke(1.dp, NyxColors.BorderSubtle)
                ) {
                    Box(
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Add,
                            contentDescription = "Yeni Profil",
                            tint = NyxColors.TextSecondary,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                }
            }

            Spacer(Modifier.width(8.dp))

            Row(verticalAlignment = Alignment.CenterVertically) {
                Surface(
                    onClick = { editMode = !editMode },
                    shape = RoundedCornerShape(9.dp),
                    color = if (editMode) NyxColors.PrimaryButtonBg else NyxColors.Bg2,
                    border = BorderStroke(1.dp, NyxColors.BorderStrong)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Edit,
                            contentDescription = "Düzenle",
                            tint = if (editMode) NyxColors.PrimaryButtonFg else NyxColors.TextPrimary,
                            modifier = Modifier.size(14.dp)
                        )
                        Text(
                            text = if (editMode) "Bitti" else "Düzenle",
                            color = if (editMode) NyxColors.PrimaryButtonFg else NyxColors.TextPrimary,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }

                Box {
                    IconButton(onClick = { showGridMenu = true }) {
                        Icon(
                            imageVector = Icons.Rounded.MoreVert,
                            contentDescription = "Izgara Seçenekleri",
                            tint = NyxColors.TextSecondary,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                    DropdownMenu(
                        expanded = showGridMenu,
                        onDismissRequest = { showGridMenu = false },
                        containerColor = NyxColors.Bg2
                    ) {
                        listOf(3 to 4, 3 to 5, 4 to 4, 4 to 5, 2 to 3).forEach { (r, c) ->
                            DropdownMenuItem(
                                text = {
                                    Text(
                                        "Izgara: ${r}×${c}",
                                        color = NyxColors.TextPrimary,
                                        fontSize = 13.sp
                                    )
                                },
                                leadingIcon = {
                                    Icon(
                                        Icons.Rounded.GridOn,
                                        contentDescription = null,
                                        tint = NyxColors.TextSecondary,
                                        modifier = Modifier.size(16.dp)
                                    )
                                },
                                onClick = {
                                    showGridMenu = false
                                    onUpdateProfileGrid(activeProfile.id, r, c)
                                }
                            )
                        }
                        if (deckStore.profiles.size > 1) {
                            DropdownMenuItem(
                                text = {
                                    Text(
                                        "Profili Sil",
                                        color = NyxColors.StatusDanger,
                                        fontSize = 13.sp
                                    )
                                },
                                leadingIcon = {
                                    Icon(
                                        Icons.Rounded.DeleteOutline,
                                        contentDescription = null,
                                        tint = NyxColors.StatusDanger,
                                        modifier = Modifier.size(16.dp)
                                    )
                                },
                                onClick = {
                                    showGridMenu = false
                                    onDeleteProfile(activeProfile.id)
                                }
                            )
                        }
                    }
                }
            }
        }

        val totalSlots = (activeProfile.rows * activeProfile.cols).coerceIn(4, 36)
        val cols = activeProfile.cols.coerceIn(2, 6)
        val buttonBySlot = remember(activeProfile) {
            activeProfile.buttons.associateBy { it.slot }
        }

        LazyVerticalGrid(
            columns = GridCells.Fixed(cols),
            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
        ) {
            items(totalSlots) { slot ->
                val btn = buttonBySlot[slot]
                if (btn != null) {
                    DeckKeycapButton(
                        button = btn,
                        editMode = editMode,
                        onTap = {
                            if (editMode) {
                                editingSlot = slot
                            } else {
                                onExecuteButton(activeProfile.id, btn)
                            }
                        },
                        onLongPress = { editingSlot = slot }
                    )
                } else {
                    EmptyDeckSlot(
                        slot = slot,
                        editMode = editMode,
                        onTap = { editingSlot = slot }
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun DeckKeycapButton(
    button: DeckButton,
    editMode: Boolean,
    onTap: () -> Unit,
    onLongPress: () -> Unit
) {
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()

    val scale by animateFloatAsState(
        targetValue = if (pressed) 0.94f else 1f,
        animationSpec = spring(stiffness = Spring.StiffnessHigh),
        label = "key_scale"
    )
    val pressDepth by animateDpAsState(
        targetValue = if (pressed) 2.dp else 0.dp,
        animationSpec = spring(stiffness = Spring.StiffnessHigh),
        label = "key_depth"
    )

    val topSheen = remember {
        Brush.verticalGradient(
            colors = listOf(
                Color(0x16FFFFFF),
                Color(0x04FFFFFF),
                Color(0x00000000)
            )
        )
    }

    Box(
        modifier = Modifier
            .aspectRatio(1f)
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
                translationY = pressDepth.toPx()
            }
            .clip(RoundedCornerShape(14.dp))
            .background(if (pressed) NyxColors.Bg3 else NyxColors.Bg2)
            .background(topSheen)
            .border(
                width = 1.dp,
                color = when {
                    pressed -> NyxColors.TextSecondary.copy(alpha = 0.4f)
                    editMode -> NyxColors.TextSecondary.copy(alpha = 0.5f)
                    else -> NyxColors.BorderStrong
                },
                shape = RoundedCornerShape(14.dp)
            )
            .combinedClickable(
                interactionSource = interactionSource,
                indication = null,
                onClick = onTap,
                onLongClick = onLongPress
            )
            .padding(8.dp)
    ) {
        // Subtle top glass edge highlight
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(1.dp)
                .align(Alignment.TopCenter)
                .background(Color(0x22FFFFFF))
        )

        Column(
            modifier = Modifier.fillMaxSize(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Icon(
                imageVector = DeckIconMapper.resolve(button.icon),
                contentDescription = button.label,
                tint = NyxColors.TextPrimary,
                modifier = Modifier.size(24.dp)
            )
            Spacer(Modifier.height(7.dp))
            Text(
                text = button.label,
                color = NyxColors.TextPrimary,
                fontSize = 11.sp,
                fontWeight = FontWeight.Medium,
                textAlign = TextAlign.Center,
                maxLines = 2,
                lineHeight = 13.sp,
                overflow = TextOverflow.Ellipsis
            )
        }

        if (editMode) {
            Box(
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .size(16.dp)
                    .clip(CircleShape)
                    .background(NyxColors.Bg3),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Rounded.Edit,
                    contentDescription = null,
                    tint = NyxColors.TextPrimary,
                    modifier = Modifier.size(10.dp)
                )
            }
        }
    }
}

@Composable
private fun EmptyDeckSlot(
    slot: Int,
    editMode: Boolean,
    onTap: () -> Unit
) {
    Surface(
        onClick = onTap,
        shape = RoundedCornerShape(14.dp),
        color = NyxColors.Bg1.copy(alpha = if (editMode) 0.9f else 0.5f),
        border = BorderStroke(
            1.dp,
            if (editMode) NyxColors.BorderStrong else NyxColors.BorderSubtle
        ),
        modifier = Modifier.aspectRatio(1f)
    ) {
        Box(contentAlignment = Alignment.Center) {
            if (editMode) {
                Icon(
                    imageVector = Icons.Rounded.Add,
                    contentDescription = "Tuş Ekle",
                    tint = NyxColors.TextSecondary,
                    modifier = Modifier.size(20.dp)
                )
            } else {
                Text(
                    text = "${slot + 1}",
                    color = NyxColors.TextMuted.copy(alpha = 0.4f),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium
                )
            }
        }
    }
}

@Composable
private fun CreateProfileDialog(
    onCreate: (name: String, rows: Int, cols: Int) -> Unit,
    onDismiss: () -> Unit
) {
    var name by remember { mutableStateOf("") }
    var rows by remember { mutableIntStateOf(3) }
    var cols by remember { mutableIntStateOf(4) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = NyxColors.Bg1,
        title = {
            Text("Yeni Deck Profili", color = NyxColors.TextPrimary, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it.take(36) },
                    label = { Text("Profil Adı") },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = NyxColors.TextPrimary,
                        unfocusedBorderColor = NyxColors.BorderStrong,
                        focusedTextColor = NyxColors.TextPrimary,
                        unfocusedTextColor = NyxColors.TextPrimary,
                        focusedLabelColor = NyxColors.TextSecondary,
                        unfocusedLabelColor = NyxColors.TextMuted
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    listOf(3 to 4, 3 to 5, 4 to 4, 4 to 5).forEach { (r, c) ->
                        val sel = rows == r && cols == c
                        Surface(
                            onClick = { rows = r; cols = c },
                            shape = RoundedCornerShape(8.dp),
                            color = if (sel) NyxColors.PrimaryButtonBg else NyxColors.Bg2,
                            border = BorderStroke(1.dp, NyxColors.BorderStrong),
                            modifier = Modifier.weight(1f)
                        ) {
                            Text(
                                text = "${r}×${c}",
                                color = if (sel) NyxColors.PrimaryButtonFg else NyxColors.TextPrimary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.padding(vertical = 8.dp)
                            )
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { if (name.isNotBlank()) onCreate(name.trim(), rows, cols) },
                enabled = name.isNotBlank(),
                colors = ButtonDefaults.buttonColors(
                    containerColor = NyxColors.PrimaryButtonBg,
                    contentColor = NyxColors.PrimaryButtonFg
                )
            ) {
                Text("Oluştur", fontWeight = FontWeight.SemiBold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("İptal", color = NyxColors.TextSecondary)
            }
        }
    )
}
