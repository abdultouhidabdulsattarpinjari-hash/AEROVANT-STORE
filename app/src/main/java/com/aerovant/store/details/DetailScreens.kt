package com.aerovant.store.details

import android.app.Activity
import android.os.Build
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.aerovant.store.AppContainer
import com.aerovant.store.BuildConfig
import com.aerovant.store.core.ads.AdManager
import com.aerovant.store.core.ads.AerovantTestNativeAdCard
import com.aerovant.store.core.common.Formatters
import com.aerovant.store.core.designsystem.*
import com.aerovant.store.core.network.AppDetailResponse
import com.aerovant.store.core.network.CreateDownloadRequest
import com.aerovant.store.core.network.DeveloperDetailResponse
import com.aerovant.store.core.network.PostReviewRequest
import com.aerovant.store.core.network.ReportAppRequest
import com.aerovant.store.home.AppRowCard
import kotlinx.coroutines.launch

@Composable
fun AppDetailsScreen(
    appId: String,
    container: AppContainer,
    activity: Activity,
    onDeveloperClick: (String) -> Unit,
    onReviewsClick: (String) -> Unit,
    onScreenshotsClick: (String) -> Unit,
    onDownloadStarted: (String) -> Unit,
    onBack: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var detail by remember { mutableStateOf<AppDetailResponse?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var statusMsg by remember { mutableStateOf<String?>(null) }
    var startingDownload by remember { mutableStateOf(false) }

    fun load() {
        loading = true; error = null
        scope.launch {
            try { detail = container.api.getAppDetail(appId) }
            catch (e: Exception) { error = e.message ?: "Failed to load app details" }
            finally { loading = false }
        }
    }
    LaunchedEffect(appId) { load() }

    if (loading) return LoadingState()
    if (error != null) return ErrorState(error!!, onRetry = ::load)
    val d = detail ?: return
    val app = d.app
    val ver = d.currentVersion

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        contentPadding = PaddingValues(vertical = 12.dp),
    ) {
        item { TextButton(onClick = onBack) { Text("← Back") } }
        item {
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Text(app.name, style = MaterialTheme.typography.headlineMedium)
                Text(
                    app.developerName + if (app.developerVerified) " ✓ Verified" else "",
                    color = AerovantColors.Cyan,
                    modifier = Modifier.clickable { onDeveloperClick(app.developerId) },
                )
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    AerovantBadge("★ ${"%.1f".format(app.averageRating)} (${app.ratingCount})", AerovantColors.Cyan)
                    AerovantBadge("${Formatters.formatCount(app.downloadCount)} downloads", AerovantColors.ElectricBlue)
                    ver?.let { AerovantBadge("v${it.version_name} · ${Formatters.formatBytes(it.file_size_bytes)}", AerovantColors.NeonViolet) }
                }
                Spacer(Modifier.height(14.dp))
                val compatible = ver == null || Build.VERSION.SDK_INT >= ver.min_android_sdk
                if (!compatible) {
                    Text("Incompatible: requires Android API ${ver?.min_android_sdk}+ (this device is API ${Build.VERSION.SDK_INT}).", color = AerovantColors.Error)
                }
                AerovantPrimaryButton(
                    text = if (startingDownload) "Preparing secure link…" else if (ver?.artifact_type == "AAB") "AAB Conversion Required" else "Download APK",
                    enabled = !startingDownload && compatible && ver != null && ver.is_directly_installable == 1,
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        startingDownload = true; statusMsg = null
                        scope.launch {
                            try {
                                val meta = container.api.createDownload(
                                    CreateDownloadRequest(appId = app.id, versionId = ver?.id, clientAndroidSdk = Build.VERSION.SDK_INT)
                                )
                                launch {
                                    container.downloader.startOrResume(app.name, meta) {
                                        // Placement #5: interstitial ONLY after download completes, with cooldown
                                        activity.runOnUiThread { AdManager.maybeShowDownloadCompletionInterstitial(activity) }
                                    }
                                }
                                onDownloadStarted(meta.downloadId)
                            } catch (e: Exception) {
                                statusMsg = "Download failed: ${e.message}"
                            } finally { startingDownload = false }
                        }
                    },
                )
                Spacer(Modifier.height(8.dp))
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(modifier = Modifier.weight(1f), onClick = {
                        scope.launch {
                            try { container.api.addToWishlist(app.id); statusMsg = "Saved to wishlist." }
                            catch (e: Exception) { statusMsg = "Sign in to save wishlist items. (${e.message})" }
                        }
                    }) { Text("Wishlist") }
                    OutlinedButton(modifier = Modifier.weight(1f), onClick = {
                        scope.launch {
                            try {
                                container.api.reportApp(
                                    app.id,
                                    ReportAppRequest(targetType = "APP", reason = "User complaint", details = "Flagged from App Details"),
                                )
                                statusMsg = "Report submitted."
                            }
                            catch (e: Exception) { statusMsg = e.message }
                        }
                    }) { Text("Report") }
                }
                statusMsg?.let { Spacer(Modifier.height(6.dp)); Text(it, color = AerovantColors.Cyan) }
            }
        }

        // AdMob TEST native ad placement #4: App details
        item { AerovantTestNativeAdCard(placementName = "App Details") }

        if (d.screenshots.isNotEmpty()) {
            item {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Screenshots", style = MaterialTheme.typography.titleLarge)
                    TextButton(onClick = { onScreenshotsClick(app.id) }) { Text("Gallery") }
                }
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(d.screenshots) { shot ->
                        AsyncImage(
                            model = container.tokenManager.apiBaseUrl.trimEnd('/') + shot.url,
                            contentDescription = "${app.name} screenshot",
                            modifier = Modifier.width(160.dp).height(260.dp),
                        )
                    }
                }
            }
        }

        item {
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Text("About this app", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(6.dp))
                Text(app.description, style = MaterialTheme.typography.bodyLarge)
                ver?.changelog?.takeIf { it.isNotBlank() }?.let {
                    Spacer(Modifier.height(10.dp))
                    Text("What's new in v${ver.version_name}", style = MaterialTheme.typography.titleMedium)
                    Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }

        item {
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Text("Security & Verification", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(6.dp))
                Text("Status: ${app.securityStatus}", style = MaterialTheme.typography.bodyMedium)
                ver?.let {
                    Text("SHA-256: ${it.sha256_checksum.take(24)}…", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("Permissions (${it.extractedPermissions.size}): ${it.extractedPermissions.joinToString().ifBlank { "None" }}", style = MaterialTheme.typography.bodyMedium)
                }
            }
        }

        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("Ratings & Reviews (${d.reviews.size})", style = MaterialTheme.typography.titleLarge)
                TextButton(onClick = { onReviewsClick(app.id) }) { Text("Write / View All") }
            }
        }
    }
}

@Composable
fun DeveloperDetailsScreen(developerId: String, container: AppContainer, onAppClick: (String) -> Unit, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var data by remember { mutableStateOf<DeveloperDetailResponse?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(developerId) {
        scope.launch {
            try { data = container.api.getDeveloper(developerId) }
            catch (e: Exception) { error = e.message }
            finally { loading = false }
        }
    }
    if (loading) return LoadingState()
    if (error != null) return ErrorState(error!!, onRetry = {})
    val dev = data ?: return

    LazyColumn(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { TextButton(onClick = onBack) { Text("← Back") } }
        item {
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Text(dev.developer.developer_name, style = MaterialTheme.typography.headlineMedium)
                AerovantBadge(dev.developer.verification_status, AerovantColors.Cyan)
                Spacer(Modifier.height(6.dp))
                dev.developer.bio?.let { Text(it) }
                Text("Support: ${dev.developer.support_email}", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        items(dev.apps) { app -> AppRowCard(app) { onAppClick(app.id) } }
    }
}

@Composable
fun RatingsAndReviewsScreen(appId: String, container: AppContainer, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var detail by remember { mutableStateOf<AppDetailResponse?>(null) }
    var rating by remember { mutableIntStateOf(5) }
    var body by remember { mutableStateOf("") }
    var msg by remember { mutableStateOf<String?>(null) }

    fun reload() {
        scope.launch { runCatching { detail = container.api.getAppDetail(appId) } }
    }
    LaunchedEffect(appId) { reload() }

    LazyColumn(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { TextButton(onClick = onBack) { Text("← Back") } }
        item {
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Text("Submit a Review", style = MaterialTheme.typography.titleMedium)
                Row {
                    (1..5).forEach { s ->
                        TextButton(onClick = { rating = s }) { Text(if (s <= rating) "★" else "☆", color = AerovantColors.Cyan) }
                    }
                }
                OutlinedTextField(value = body, onValueChange = { body = it }, label = { Text("Share your honest experience") }, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(8.dp))
                AerovantPrimaryButton(
                    text = "Post Review",
                    enabled = body.length >= 3,
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        scope.launch {
                            try {
                                container.api.postReview(appId, PostReviewRequest(rating = rating, body = body.trim()))
                                body = ""; msg = "Review posted."; reload()
                            } catch (e: Exception) { msg = e.message }
                        }
                    },
                )
                msg?.let { Spacer(Modifier.height(6.dp)); Text(it, color = AerovantColors.Cyan) }
            }
        }
        items(detail?.reviews ?: emptyList()) { rv ->
            GlassCard(modifier = Modifier.fillMaxWidth()) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(rv.author_name, style = MaterialTheme.typography.titleMedium)
                    AerovantBadge("★ ${rv.rating}" + if (rv.verified_download == 1) " · Verified Download" else "")
                }
                Spacer(Modifier.height(4.dp))
                Text(rv.body)
                rv.developer_reply?.let {
                    Spacer(Modifier.height(6.dp))
                    Text("Developer reply: $it", color = AerovantColors.Cyan, style = MaterialTheme.typography.bodyMedium)
                }
            }
        }
    }
}

@Composable
fun ScreenshotsGalleryScreen(appId: String, container: AppContainer, onBack: () -> Unit) {
    var detail by remember { mutableStateOf<AppDetailResponse?>(null) }
    LaunchedEffect(appId) { runCatching { detail = container.api.getAppDetail(appId) } }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        TextButton(onClick = onBack) { Text("← Back") }
        Text("Screenshots Gallery", style = MaterialTheme.typography.headlineMedium)
        Spacer(Modifier.height(10.dp))
        val shots = detail?.screenshots ?: emptyList()
        if (shots.isEmpty()) {
            EmptyState("No screenshots uploaded", "Screenshots uploaded by the developer will appear here.")
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                items(shots) { shot ->
                    AsyncImage(
                        model = container.tokenManager.apiBaseUrl.trimEnd('/') + shot.url,
                        contentDescription = "App screenshot",
                        modifier = Modifier.fillMaxWidth().height(420.dp),
                    )
                }
            }
        }
    }
}
