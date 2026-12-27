package com.aerovant.store.updates

import android.os.Build
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.aerovant.store.AppContainer
import com.aerovant.store.core.ads.AerovantTestBannerAd
import com.aerovant.store.core.common.Formatters
import com.aerovant.store.core.designsystem.*
import com.aerovant.store.core.network.CreateDownloadRequest
import com.aerovant.store.core.network.InstalledPackageRequest
import com.aerovant.store.core.network.UpdateCheckRequest
import com.aerovant.store.core.network.UpdateItemDto
import com.aerovant.store.core.security.ApkSecurityVerifier
import com.aerovant.store.core.security.InstalledAppInfo
import kotlinx.coroutines.launch

@Composable
fun AppUpdatesScreen(
    container: AppContainer,
    onOpenInstalled: () -> Unit,
    onDownloadStarted: (String) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var updates by remember { mutableStateOf<List<UpdateItemDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }

    fun checkNow() {
        loading = true; error = null
        scope.launch {
            try {
                val installed = ApkSecurityVerifier.listInstalledApps(context).map {
                    InstalledPackageRequest(
                        packageName = it.packageName,
                        versionCode = it.versionCode,
                        signingCertSha256 = it.signingCertSha256 ?: "",
                    )
                }
                updates = container.api.checkUpdates(UpdateCheckRequest(installedPackages = installed)).updates
            } catch (e: Exception) {
                error = e.message ?: "Unable to check updates"
            } finally { loading = false }
        }
    }
    LaunchedEffect(Unit) { checkNow() }

    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        Row(modifier = Modifier.fillMaxWidth().padding(top = 12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("App Updates", style = MaterialTheme.typography.headlineMedium)
            TextButton(onClick = onOpenInstalled) { Text("Installed") }
        }
        // AdMob TEST banner placement #6: Updates screen
        AerovantTestBannerAd(placementName = "Updates")

        when {
            loading -> LoadingState("Comparing installed versions with AEROVANT Store…")
            error != null -> ErrorState(error!!, onRetry = ::checkNow)
            updates.isEmpty() -> EmptyState("Everything is up to date", "No approved newer versions found for your installed apps.", "Check again", ::checkNow)
            else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(updates) { upd ->
                    GlassCard(modifier = Modifier.fillMaxWidth()) {
                        Text(upd.name, style = MaterialTheme.typography.titleMedium)
                        Text("v${upd.installedVersionCode} → v${upd.latestVersionName} (${Formatters.formatBytes(upd.fileSizeBytes)})", color = AerovantColors.Cyan)
                        upd.changelog?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
                        if (upd.signatureCompatible == false) {
                            Text("Signature mismatch detected — update blocked for security.", color = AerovantColors.Error)
                        } else {
                            Spacer(Modifier.height(8.dp))
                            AerovantPrimaryButton(
                                text = "Download Update",
                                modifier = Modifier.fillMaxWidth(),
                                onClick = {
                                    scope.launch {
                                        val meta = container.api.createDownload(
                                            CreateDownloadRequest(appId = upd.appId, versionId = upd.latestVersionId, clientAndroidSdk = Build.VERSION.SDK_INT)
                                        )
                                        launch { container.downloader.startOrResume(upd.name, meta) }
                                        onDownloadStarted(meta.downloadId)
                                    }
                                },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun InstalledAppsScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val apps by remember { mutableStateOf<List<InstalledAppInfo>>(ApkSecurityVerifier.listInstalledApps(context)) }
    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        TextButton(onClick = onBack, modifier = Modifier.padding(top = 8.dp)) { Text("← Back") }
        Text("Installed Apps (${apps.size})", style = MaterialTheme.typography.headlineMedium)
        Spacer(Modifier.height(10.dp))
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(apps) { app ->
                GlassCard(modifier = Modifier.fillMaxWidth()) {
                    Text(app.appName, style = MaterialTheme.typography.titleMedium)
                    Text("${app.packageName} · v${app.versionName} (${app.versionCode})", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}
