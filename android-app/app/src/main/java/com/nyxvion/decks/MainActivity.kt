package com.nyxvion.decks

import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import com.nyxvion.decks.state.NyxConsoleViewModel
import com.nyxvion.decks.ui.NyxRootApp

class MainActivity : ComponentActivity() {
    private val viewModel: NyxConsoleViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
        )
        setContent {
            NyxRootApp(viewModel = viewModel)
        }
    }
}
