package com.aerovant.store

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.*
import com.aerovant.store.core.designsystem.AerovantTheme
import com.aerovant.store.navigation.AerovantNavHost

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val container = (application as AerovantApplication).container
        setContent {
            var themeMode by remember { mutableStateOf(container.tokenManager.themeMode) }
            AerovantTheme(themeMode = themeMode) {
                AerovantNavHost(
                    container = container,
                    activity = this,
                    themeMode = themeMode,
                    onThemeChange = { next ->
                        themeMode = next
                        container.tokenManager.themeMode = next
                    },
                )
            }
        }
    }
}
