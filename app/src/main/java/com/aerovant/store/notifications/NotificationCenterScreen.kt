package com.aerovant.store.notifications

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.aerovant.store.AppContainer
import com.aerovant.store.core.designsystem.*
import com.aerovant.store.core.network.NotificationDto
import kotlinx.coroutines.launch

@Composable
fun NotificationCenterScreen(container: AppContainer, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var list by remember { mutableStateOf<List<NotificationDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }

    fun load() {
        loading = true; error = null
        scope.launch {
            try { list = container.api.getNotifications().items }
            catch (e: Exception) { error = e.message ?: "Sign in required for notifications" }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { load() }

    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        TextButton(onClick = onBack, modifier = Modifier.padding(top = 8.dp)) { Text("← Back") }
        Text("Notifications", style = MaterialTheme.typography.headlineMedium)
        when {
            loading -> LoadingState()
            error != null -> ErrorState(error!!, onRetry = ::load)
            list.isEmpty() -> EmptyState("No notifications yet", "Release alerts, approvals, updates, and security notices appear here.")
            else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(vertical = 12.dp)) {
                items(list) { n ->
                    GlassCard(modifier = Modifier.fillMaxWidth().clickable {
                        scope.launch { runCatching { container.api.markNotificationRead(n.id); load() } }
                    }) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(n.title, style = MaterialTheme.typography.titleMedium)
                            if (n.is_read == 0) AerovantBadge("NEW", AerovantColors.Cyan)
                        }
                        Spacer(Modifier.height(4.dp))
                        Text(n.body, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}
