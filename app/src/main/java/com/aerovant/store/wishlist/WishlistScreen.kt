package com.aerovant.store.wishlist

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.aerovant.store.AppContainer
import com.aerovant.store.core.designsystem.*
import com.aerovant.store.core.network.AppSummaryDto
import com.aerovant.store.home.AppRowCard
import kotlinx.coroutines.launch

@Composable
fun WishlistScreen(container: AppContainer, onAppClick: (String) -> Unit, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var itemsList by remember { mutableStateOf<List<AppSummaryDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }

    fun load() {
        loading = true; error = null
        scope.launch {
            try { itemsList = container.api.getWishlist().items }
            catch (e: Exception) { error = e.message ?: "Sign in required to view wishlist" }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { load() }

    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        TextButton(onClick = onBack, modifier = Modifier.padding(top = 8.dp)) { Text("← Back") }
        Text("Wishlist", style = MaterialTheme.typography.headlineMedium)
        when {
            loading -> LoadingState()
            error != null -> ErrorState(error!!, onRetry = ::load)
            itemsList.isEmpty() -> EmptyState("Wishlist is empty", "Save approved apps to find them quickly later.")
            else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(vertical = 12.dp)) {
                items(itemsList) { app -> AppRowCard(app) { onAppClick(app.id) } }
            }
        }
    }
}
