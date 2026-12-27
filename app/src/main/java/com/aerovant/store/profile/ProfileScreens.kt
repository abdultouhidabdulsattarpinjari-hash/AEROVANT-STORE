package com.aerovant.store.profile

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.aerovant.store.AppContainer
import com.aerovant.store.core.ads.AerovantTestBannerAd
import com.aerovant.store.core.common.Formatters
import com.aerovant.store.core.designsystem.*
import com.aerovant.store.core.network.HistoryItemDto
import kotlinx.coroutines.launch

@Composable
fun UserProfileScreen(
    container: AppContainer,
    onWishlistClick: () -> Unit,
    onNotificationsClick: () -> Unit,
    onHistoryClick: () -> Unit,
    onDownloadsClick: () -> Unit,
    onSettingsClick: () -> Unit,
    onLoginClick: () -> Unit,
    onSignedOut: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val hasToken = !container.tokenManager.accessToken.isNullOrBlank()
    var email by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(hasToken) {
        if (hasToken) {
            runCatching {
                val me = container.api.me()
                @Suppress("UNCHECKED_CAST")
                email = (me["user"] as? Map<String, Any?>)?.get("email")?.toString()
            }
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(vertical = 14.dp),
    ) {
        item {
            Text("Profile", style = MaterialTheme.typography.headlineMedium)
            Spacer(Modifier.height(6.dp))
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Text(if (hasToken) email ?: "Signed-in User" else "Guest Mode", style = MaterialTheme.typography.titleLarge)
                Spacer(Modifier.height(6.dp))
                if (!hasToken) {
                    AerovantPrimaryButton("Sign In / Register", onClick = onLoginClick, modifier = Modifier.fillMaxWidth())
                } else {
                    OutlinedButton(onClick = {
                        scope.launch {
                            runCatching { container.api.logout() }
                            container.tokenManager.clearSession()
                            onSignedOut()
                        }
                    }, modifier = Modifier.fillMaxWidth()) { Text("Sign Out") }
                }
            }
        }

        // AdMob TEST banner placement #7: Profile screen
        item { AerovantTestBannerAd(placementName = "Profile") }

        val menuItems = listOf(
            "Download Manager" to onDownloadsClick,
            "Download History" to onHistoryClick,
            "Wishlist" to onWishlistClick,
            "Notification Center" to onNotificationsClick,
            "Settings, Theme & Legal" to onSettingsClick,
        )
        items(menuItems) { (label, action) ->
            GlassCard(modifier = Modifier.fillMaxWidth().clickable(onClick = action)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(label, style = MaterialTheme.typography.titleMedium)
                    Text("→", color = AerovantColors.Cyan)
                }
            }
        }
    }
}

@Composable
fun DownloadHistoryScreen(container: AppContainer, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var history by remember { mutableStateOf<List<HistoryItemDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        scope.launch {
            try { history = container.api.getDownloadHistory().items }
            catch (e: Exception) { error = e.message ?: "Sign in required for download history" }
            finally { loading = false }
        }
    }

    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        TextButton(onClick = onBack, modifier = Modifier.padding(top = 8.dp)) { Text("← Back") }
        Text("Download History", style = MaterialTheme.typography.headlineMedium)
        when {
            loading -> LoadingState()
            error != null -> ErrorState(error!!) {}
            history.isEmpty() -> EmptyState("No download history", "Completed and attempted downloads are logged here.")
            else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(vertical = 12.dp)) {
                items(history) { item ->
                    GlassCard(modifier = Modifier.fillMaxWidth()) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("${item.app_name} v${item.version_name}", style = MaterialTheme.typography.titleMedium)
                            AerovantBadge(item.status)
                        }
                        Text("${Formatters.formatBytes(item.total_bytes)} · ${item.created_at}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}
