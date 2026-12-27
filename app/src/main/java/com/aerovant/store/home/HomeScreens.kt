package com.aerovant.store.home

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.aerovant.store.AppContainer
import com.aerovant.store.core.ads.AerovantTestBannerAd
import com.aerovant.store.core.common.Formatters
import com.aerovant.store.core.designsystem.*
import com.aerovant.store.core.network.AppSummaryDto
import com.aerovant.store.core.network.HomeResponse
import kotlinx.coroutines.launch

@Composable
fun AppRowCard(app: AppSummaryDto, onClick: () -> Unit) {
    GlassCard(modifier = Modifier.fillMaxWidth().clickable(onClick = onClick)) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Column(modifier = Modifier.weight(1f)) {
                Text(app.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text("${app.developerName} · ${app.categoryName}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(4.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    AerovantBadge(text = "★ ${"%.1f".format(app.averageRating)}", color = AerovantColors.Cyan)
                    AerovantBadge(text = "${Formatters.formatCount(app.downloadCount)} dl", color = AerovantColors.ElectricBlue)
                    app.fileSizeBytes?.let { AerovantBadge(text = Formatters.formatBytes(it), color = AerovantColors.NeonViolet) }
                }
            }
            Text("View →", color = AerovantColors.Cyan, style = MaterialTheme.typography.labelMedium)
        }
    }
}

@Composable
fun HomeDashboardScreen(
    container: AppContainer,
    onSearchClick: () -> Unit,
    onAppClick: (String) -> Unit,
    onSeeAllTrending: () -> Unit,
    onSeeAllFeatured: () -> Unit,
    onSeeAllNew: () -> Unit,
    onCategoriesClick: () -> Unit,
    onDownloadsClick: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<HomeResponse?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var showServerDialog by remember { mutableStateOf(false) }

    fun load() {
        loading = true; error = null
        scope.launch {
            try { state = container.api.getHome() }
            catch (e: Exception) { error = e.message ?: "Unable to connect to AEROVANT API" }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { load() }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        contentPadding = PaddingValues(vertical = 14.dp),
    ) {
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column {
                    Text("AEROVANT Store", style = MaterialTheme.typography.headlineMedium)
                    Text("Admin-reviewed Android apps only", style = MaterialTheme.typography.bodyMedium, color = AerovantColors.Cyan)
                }
                Row {
                    IconButton(onClick = onSearchClick) { Icon(Icons.Default.Search, contentDescription = "Search apps") }
                    TextButton(onClick = onDownloadsClick) { Text("Downloads") }
                }
            }
        }

        // AdMob TEST banner placement #1: Home screen
        item { AerovantTestBannerAd(placementName = "Home") }

        when {
            loading -> item { LoadingState("Connecting to AEROVANT Store…") }
            error != null -> item {
                ErrorState(
                    message = error!!,
                    onRetry = ::load,
                    secondaryLabel = "Server URL",
                    onSecondary = { showServerDialog = true },
                )
            }
            state != null -> {
                val home = state!!
                item {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Categories", style = MaterialTheme.typography.titleLarge)
                        TextButton(onClick = onCategoriesClick) { Text("See all") }
                    }
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(home.categories) { cat ->
                            AssistChip(onClick = onCategoriesClick, label = { Text(cat.name) })
                        }
                    }
                }

                item { SectionHeader("Featured Apps", onSeeAllFeatured) }
                if (home.featured.isEmpty()) {
                    item { EmptyState("No featured apps yet", "Approved apps marked as Featured by admins appear here.") }
                } else {
                    items(home.featured) { app -> AppRowCard(app) { onAppClick(app.id) } }
                }

                item { SectionHeader("Trending Now", onSeeAllTrending) }
                if (home.trending.isEmpty()) {
                    item { EmptyState("No trending apps yet", "Real downloads drive trending rankings.") }
                } else {
                    items(home.trending) { app -> AppRowCard(app) { onAppClick(app.id) } }
                }

                item { SectionHeader("New Releases", onSeeAllNew) }
                if (home.newReleases.isEmpty()) {
                    item { EmptyState("No published releases yet", "Apps appear here only after passing security validation and manual admin approval.") }
                } else {
                    items(home.newReleases) { app -> AppRowCard(app) { onAppClick(app.id) } }
                }
            }
        }
    }

    if (showServerDialog) {
        ServerUrlDialog(
            currentUrl = container.tokenManager.apiBaseUrl,
            onSave = { newUrl ->
                container.updateApiBaseUrl(newUrl)
                showServerDialog = false
                load()
            },
            onDismiss = { showServerDialog = false },
        )
    }
}

@Composable
private fun SectionHeader(title: String, onSeeAll: () -> Unit) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = MaterialTheme.typography.titleLarge)
        TextButton(onClick = onSeeAll) { Text("See all") }
    }
}

@Composable
fun FilteredAppListScreen(
    title: String,
    container: AppContainer,
    appType: String? = null,
    categorySlug: String? = null,
    sort: String = "latest",
    onBack: (() -> Unit)? = null,
    onAppClick: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var apps by remember { mutableStateOf<List<AppSummaryDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var showServerDialog by remember { mutableStateOf(false) }

    fun load() {
        loading = true; error = null
        scope.launch {
            try {
                apps = if (appType == "GAME" && categorySlug == null) {
                    container.api.getGames(sort = sort).items
                } else {
                    container.api.getApps(category = categorySlug, sort = sort, type = appType).items
                }
            } catch (e: Exception) {
                error = e.message ?: "Failed to load apps"
            } finally { loading = false }
        }
    }
    LaunchedEffect(title, categorySlug, sort) { load() }

    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 12.dp)) {
            onBack?.let { TextButton(onClick = it) { Text("←") } }
            Text(title, style = MaterialTheme.typography.headlineMedium)
        }
        when {
            loading -> LoadingState()
            error != null -> ErrorState(
                message = error!!,
                onRetry = ::load,
                secondaryLabel = "Server URL",
                onSecondary = { showServerDialog = true },
            )
            apps.isEmpty() -> EmptyState("Nothing published yet", "Only approved and published apps appear in $title.")
            else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(vertical = 12.dp)) {
                items(apps) { app -> AppRowCard(app) { onAppClick(app.id) } }
            }
        }
    }

    if (showServerDialog) {
        ServerUrlDialog(
            currentUrl = container.tokenManager.apiBaseUrl,
            onSave = { newUrl ->
                container.updateApiBaseUrl(newUrl)
                showServerDialog = false
                load()
            },
            onDismiss = { showServerDialog = false },
        )
    }
}
