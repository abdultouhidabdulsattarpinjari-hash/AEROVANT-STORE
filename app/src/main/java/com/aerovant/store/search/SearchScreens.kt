package com.aerovant.store.search

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.aerovant.store.AppContainer
import com.aerovant.store.core.ads.AerovantTestNativeAdCard
import com.aerovant.store.core.designsystem.*
import com.aerovant.store.core.network.AppSummaryDto
import com.aerovant.store.home.AppRowCard
import kotlinx.coroutines.launch

@Composable
fun SearchScreen(
    container: AppContainer,
    onAppClick: (String) -> Unit,
    onOpenFilters: () -> Unit,
    selectedType: String?,
    selectedSort: String,
    onBack: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<AppSummaryDto>>(emptyList()) }
    var searched by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun runSearch() {
        loading = true; error = null; searched = true
        scope.launch {
            try {
                results = container.api.search(query.trim(), type = selectedType, sort = selectedSort).items
            } catch (e: Exception) {
                error = e.message ?: "Search failed"
            } finally { loading = false }
        }
    }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            TextButton(onClick = onBack) { Text("← Back") }
            TextButton(onClick = onOpenFilters) { Text("Filters ($selectedSort)") }
        }
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            label = { Text("Search approved apps & games…") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        AerovantPrimaryButton(text = if (loading) "Searching…" else "Search", onClick = ::runSearch, enabled = !loading, modifier = Modifier.fillMaxWidth())

        // AdMob TEST native ad placement #3: Search results
        AerovantTestNativeAdCard(placementName = "Search")

        when {
            loading -> LoadingState("Querying store database…")
            error != null -> ErrorState(error!!, onRetry = ::runSearch)
            searched && results.isEmpty() -> EmptyState("No matching published apps", "Pending and rejected apps are excluded from search.")
            else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(results) { app -> AppRowCard(app) { onAppClick(app.id) } }
            }
        }
    }
}

@Composable
fun SearchFiltersScreen(
    currentType: String?,
    currentSort: String,
    onApply: (type: String?, sort: String) -> Unit,
    onBack: () -> Unit,
) {
    var type by remember { mutableStateOf(currentType) }
    var sort by remember { mutableStateOf(currentSort) }

    Column(modifier = Modifier.fillMaxSize().padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        TextButton(onClick = onBack) { Text("← Back") }
        Text("Search Filters", style = MaterialTheme.typography.headlineMedium)
        GlassCard(modifier = Modifier.fillMaxWidth()) {
            Text("Type", style = MaterialTheme.typography.titleMedium)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = type == null, onClick = { type = null }, label = { Text("All") })
                FilterChip(selected = type == "APP", onClick = { type = "APP" }, label = { Text("Apps") })
                FilterChip(selected = type == "GAME", onClick = { type = "GAME" }, label = { Text("Games") })
            }
            Spacer(Modifier.height(12.dp))
            Text("Sort By", style = MaterialTheme.typography.titleMedium)
            val sorts = listOf("latest" to "Latest", "popular" to "Most Downloaded", "rating" to "Highest Rated", "updated" to "Recently Updated")
            sorts.forEach { (k, label) ->
                Row(modifier = Modifier.fillMaxWidth()) {
                    RadioButton(selected = sort == k, onClick = { sort = k })
                    Text(label, modifier = Modifier.padding(top = 12.dp))
                }
            }
        }
        AerovantPrimaryButton("Apply Filters", onClick = { onApply(type, sort) }, modifier = Modifier.fillMaxWidth())
    }
}
