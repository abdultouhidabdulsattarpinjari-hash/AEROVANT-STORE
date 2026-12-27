package com.aerovant.store.settings

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.aerovant.store.AppContainer
import com.aerovant.store.BuildConfig
import com.aerovant.store.core.designsystem.*
import kotlinx.coroutines.launch

@Composable
fun SettingsScreen(
    container: AppContainer,
    themeMode: ThemeMode,
    onThemeChange: (ThemeMode) -> Unit,
    onPrivacyClick: () -> Unit,
    onTermsClick: () -> Unit,
    onHelpClick: () -> Unit,
    onAboutClick: () -> Unit,
    onAccountDeleted: () -> Unit,
    onBack: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var showDeleteConfirm by remember { mutableStateOf(false) }
    var showServerDialog by remember { mutableStateOf(false) }
    var currentApiUrl by remember { mutableStateOf(container.tokenManager.apiBaseUrl) }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        TextButton(onClick = onBack) { Text("← Back") }
        Text("Settings", style = MaterialTheme.typography.headlineMedium)

        GlassCard(modifier = Modifier.fillMaxWidth().clickable { showServerDialog = true }) {
            Text("Backend Server URL", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(4.dp))
            Text(currentApiUrl, style = MaterialTheme.typography.bodyMedium, color = AerovantColors.Cyan)
            Text("Tap to switch to a live HTTPS server (Render / Railway / Cloud Run)", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }

        GlassCard(modifier = Modifier.fillMaxWidth()) {
            Text("Theme", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ThemeMode.entries.forEach { mode ->
                    FilterChip(selected = themeMode == mode, onClick = { onThemeChange(mode) }, label = { Text(mode.name.lowercase().replaceFirstChar { it.uppercase() }) })
                }
            }
        }

        GlassCard(modifier = Modifier.fillMaxWidth()) {
            Text("AdMob Mode", style = MaterialTheme.typography.titleMedium)
            Text("Test ads only (BuildConfig.ADMOB_TEST_MODE = ${BuildConfig.ADMOB_TEST_MODE})", style = MaterialTheme.typography.bodyMedium, color = AerovantColors.Warning)
        }

        listOf(
            "Privacy Policy" to onPrivacyClick,
            "Terms and Conditions" to onTermsClick,
            "Help and Support" to onHelpClick,
            "About AEROVANT Store" to onAboutClick,
        ).forEach { (label, click) ->
            GlassCard(modifier = Modifier.fillMaxWidth().clickable(onClick = click)) {
                Text(label, style = MaterialTheme.typography.titleMedium)
            }
        }

        if (!container.tokenManager.accessToken.isNullOrBlank()) {
            OutlinedButton(onClick = { showDeleteConfirm = true }, modifier = Modifier.fillMaxWidth()) {
                Text("Delete My Account & Data", color = AerovantColors.Error)
            }
        }
    }

    if (showServerDialog) {
        ServerUrlDialog(
            currentUrl = currentApiUrl,
            onSave = { newUrl ->
                if (container.updateApiBaseUrl(newUrl)) {
                    currentApiUrl = container.tokenManager.apiBaseUrl
                }
                showServerDialog = false
            },
            onDismiss = { showServerDialog = false },
        )
    }

    if (showDeleteConfirm) {
        AlertDialog(
            onDismissRequest = { showDeleteConfirm = false },
            title = { Text("Delete Account?") },
            text = { Text("This permanently anonymizes your account and revokes active tokens.") },
            confirmButton = {
                TextButton(onClick = {
                    showDeleteConfirm = false
                    scope.launch {
                        runCatching { container.api.deleteAccount() }
                        container.tokenManager.clearSession()
                        onAccountDeleted()
                    }
                }) { Text("Delete", color = AerovantColors.Error) }
            },
            dismissButton = { TextButton(onClick = { showDeleteConfirm = false }) { Text("Cancel") } },
        )
    }
}

@Composable
fun LegalDocumentScreen(title: String, paragraphs: List<String>, onBack: () -> Unit) {
    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        TextButton(onClick = onBack) { Text("← Back") }
        Text(title, style = MaterialTheme.typography.headlineMedium)
        GlassCard(modifier = Modifier.fillMaxWidth()) {
            paragraphs.forEachIndexed { idx, p ->
                Text(p, style = MaterialTheme.typography.bodyLarge)
                if (idx < paragraphs.lastIndex) Spacer(Modifier.height(10.dp))
            }
        }
    }
}
