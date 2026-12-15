package com.narragol.ai

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.narragol.ai.ui.NarraGolApp
import com.narragol.ai.ui.theme.NarraGolTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            NarraGolTheme {
                NarraGolApp()
            }
        }
    }
}
