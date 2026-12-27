package com.aerovant.store.categories

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.aerovant.store.AppContainer
import com.aerovant.store.core.ads.AerovantTestBannerAd
import com.aerovant.store.core.designsystem.*
import com.aerovant.store.core.network.CategoryDto
import kotlinx.coroutines.launch

@Composable
fun CategoriesScreen(
    container: AppContainer,
    onCategoryClick: (slug: String, name: String) -> Unit,
    onBack: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var itemsList by remember { mutableStateOf<List<CategoryDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }

    fun load() {
        loading = true; error = null
        scope.launch {
            try { itemsList = container.api.getCategories().categories }
            catch (e: Exception) { error = e.message ?: "Failed to load categories" }
            finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { load() }

    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        Row(modifier = Modifier.padding(top = 12.dp)) {
            TextButton(onClick = onBack) { Text("← Back") }
            Text("Categories", style = MaterialTheme.typography.headlineMedium)
        }
        // AdMob TEST banner placement #2: Categories screen
        AerovantTestBannerAd(placementName = "Categories")

        when {
            loading -> LoadingState()
            error != null -> ErrorState(error!!, onRetry = ::load)
            else -> LazyVerticalGrid(
                columns = GridCells.Fixed(2),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(vertical = 12.dp),
            ) {
                items(itemsList) { cat ->
                    GlassCard(modifier = Modifier.fillMaxWidth().clickable { onCategoryClick(cat.slug, cat.name) }) {
                        Text(cat.name, style = MaterialTheme.typography.titleMedium)
                        Spacer(Modifier.height(4.dp))
                        Text("${cat.app_count} published", style = MaterialTheme.typography.bodyMedium, color = AerovantColors.Cyan)
                    }
                }
            }
        }
    }
}
