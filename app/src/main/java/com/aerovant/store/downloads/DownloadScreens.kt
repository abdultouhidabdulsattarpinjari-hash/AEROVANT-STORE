package com.aerovant.store.downloads

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.aerovant.store.AppContainer
import com.aerovant.store.core.common.Formatters
import com.aerovant.store.core.database.DownloadTaskEntity
import com.aerovant.store.core.designsystem.*
import com.aerovant.store.core.downloads.ApkInstaller
import com.aerovant.store.core.downloads.InstallLaunchResult
import com.aerovant.store.core.downloads.PackageInstallReceiver
import com.aerovant.store.core.network.DownloadCreateResponse
import kotlinx.coroutines.launch

@Composable
fun DownloadManagerScreen(
    container: AppContainer,
    onProgressClick: (String) -> Unit,
    onCompletedClick: () -> Unit,
    onBack: () -> Unit,
) {
    val tasks by container.database.downloadTaskDao().observeAll().collectAsState(initial = emptyList())
    val scope = rememberCoroutineScope()

    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        Row(modifier = Modifier.fillMaxWidth().padding(top = 12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            TextButton(onClick = onBack) { Text("← Back") }
            TextButton(onClick = onCompletedClick) { Text("Completed") }
        }
        Text("Download Manager", style = MaterialTheme.typography.headlineMedium)
        Spacer(Modifier.height(10.dp))
        if (tasks.isEmpty()) {
            EmptyState("No active downloads", "Real APK downloads with SHA-256 verification appear here.")
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(tasks, key = { it.downloadId }) { task ->
                    DownloadTaskCard(
                        task = task,
                        onClick = { onProgressClick(task.downloadId) },
                        onPause = { container.downloader.pause(task.downloadId) },
                        onCancel = { container.downloader.cancel(task.downloadId) },
                        onResume = {
                            scope.launch {
                                container.downloader.startOrResume(
                                    task.appName,
                                    DownloadCreateResponse(
                                        downloadId = task.downloadId,
                                        appId = task.appId,
                                        packageName = task.packageName,
                                        versionId = task.versionId,
                                        versionName = task.versionName,
                                        versionCode = task.versionCode,
                                        fileName = task.fileName,
                                        fileSizeBytes = task.totalBytes,
                                        sha256Checksum = task.expectedSha256,
                                        signingCertSha256 = null,
                                        minAndroidSdk = 24,
                                        downloadUrl = task.downloadUrl,
                                    ),
                                )
                            }
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun DownloadTaskCard(
    task: DownloadTaskEntity,
    onClick: () -> Unit,
    onPause: () -> Unit,
    onResume: () -> Unit,
    onCancel: () -> Unit,
) {
    val progress = if (task.totalBytes > 0) (task.bytesDownloaded.toFloat() / task.totalBytes.toFloat()).coerceIn(0f, 1f) else 0f
    GlassCard(modifier = Modifier.fillMaxWidth().clickable(onClick = onClick)) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("${task.appName} v${task.versionName}", style = MaterialTheme.typography.titleMedium)
            AerovantBadge(task.status, if (task.status == "COMPLETED") AerovantColors.Success else if (task.status == "FAILED") AerovantColors.Error else AerovantColors.Cyan)
        }
        Spacer(Modifier.height(6.dp))
        LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(6.dp))
        Text(
            "${(progress * 100).toInt()}% · ${Formatters.formatBytes(task.bytesDownloaded)} / ${Formatters.formatBytes(task.totalBytes)}" +
                if (task.status == "DOWNLOADING") " · ${Formatters.formatSpeed(task.speedBytesPerSec)}" else "",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        task.errorMessage?.let { Text(it, color = AerovantColors.Error, style = MaterialTheme.typography.bodyMedium) }
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (task.status == "DOWNLOADING") OutlinedButton(onClick = onPause) { Text("Pause") }
            if (task.status == "PAUSED" || task.status == "FAILED") OutlinedButton(onClick = onResume) { Text("Resume / Retry") }
            if (task.status in listOf("DOWNLOADING", "PAUSED", "QUEUED")) TextButton(onClick = onCancel) { Text("Cancel") }
        }
    }
}

@Composable
fun DownloadProgressScreen(downloadId: String, container: AppContainer, onBack: () -> Unit) {
    val context = LocalContext.current
    val tasks by container.database.downloadTaskDao().observeAll().collectAsState(initial = emptyList())
    val task = tasks.firstOrNull { it.downloadId == downloadId }
    val lastInstalled by PackageInstallReceiver.lastInstalledEvent.collectAsState()
    var installError by remember { mutableStateOf<String?>(null) }
    var showUnknownSourcesDialog by remember { mutableStateOf(false) }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        TextButton(onClick = onBack) { Text("← Back") }
        Text("Download Progress", style = MaterialTheme.typography.headlineMedium)
        if (task == null) return@Column EmptyState("Download not found", "Return to Download Manager.")
        val progress = if (task.totalBytes > 0) (task.bytesDownloaded.toFloat() / task.totalBytes.toFloat()).coerceIn(0f, 1f) else 0f

        GlassCard(modifier = Modifier.fillMaxWidth()) {
            Text("${task.appName} v${task.versionName}", style = MaterialTheme.typography.titleLarge)
            Text("Package: ${task.packageName}", color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(10.dp))
            LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth().height(8.dp))
            Spacer(Modifier.height(8.dp))
            Text("${(progress * 100).toInt()}% complete · ${Formatters.formatBytes(task.bytesDownloaded)} / ${Formatters.formatBytes(task.totalBytes)}")
            if (task.status == "DOWNLOADING") Text("Speed: ${Formatters.formatSpeed(task.speedBytesPerSec)}", color = AerovantColors.Cyan)
            Text("SHA-256 Verified: ${if (task.checksumVerified) "YES ✓" else "Pending"}")
            lastInstalled?.takeIf { it.contains(task.packageName) }?.let {
                Spacer(Modifier.height(6.dp))
                AerovantBadge("Confirmed installed by Android OS", AerovantColors.Success)
            }
            installError?.let { Spacer(Modifier.height(6.dp)); Text(it, color = AerovantColors.Error) }
            Spacer(Modifier.height(14.dp))
            if (task.status == "COMPLETED" && task.checksumVerified) {
                AerovantPrimaryButton(
                    text = "Install via Android Package Installer",
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        installError = null
                        when (val result = ApkInstaller.launchOfficialInstaller(context, task.localPath, task.packageName, task.expectedSha256)) {
                            is InstallLaunchResult.LaunchedInstaller -> Unit
                            is InstallLaunchResult.NeedsUnknownSourcesPermission -> showUnknownSourcesDialog = true
                            is InstallLaunchResult.Error -> installError = result.message
                        }
                    },
                )
            }
        }
    }

    if (showUnknownSourcesDialog) {
        AlertDialog(
            onDismissRequest = { showUnknownSourcesDialog = false },
            title = { Text("Allow Unknown App Installs") },
            text = { Text("Android requires your explicit permission before AEROVANT Store can hand a verified APK to the official system Package Installer. We never install apps silently.") },
            confirmButton = {
                TextButton(onClick = { showUnknownSourcesDialog = false; ApkInstaller.openUnknownSourcesSettings(context) }) { Text("Open Settings") }
            },
            dismissButton = {
                TextButton(onClick = { showUnknownSourcesDialog = false }) { Text("Cancel") }
            },
        )
    }
}

@Composable
fun CompletedDownloadsScreen(container: AppContainer, onProgressClick: (String) -> Unit, onBack: () -> Unit) {
    val tasks by container.database.downloadTaskDao().observeAll().collectAsState(initial = emptyList())
    val completed = tasks.filter { it.status == "COMPLETED" }
    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        TextButton(onClick = onBack) { Text("← Back") }
        Text("Completed Downloads", style = MaterialTheme.typography.headlineMedium)
        Spacer(Modifier.height(10.dp))
        if (completed.isEmpty()) {
            EmptyState("No completed downloads", "Verified APK packages ready for installation appear here.")
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(completed) { task ->
                    GlassCard(modifier = Modifier.fillMaxWidth().clickable { onProgressClick(task.downloadId) }) {
                        Text("${task.appName} v${task.versionName}", style = MaterialTheme.typography.titleMedium)
                        Text("${Formatters.formatBytes(task.totalBytes)} · SHA-256 Verified ✓", color = AerovantColors.Success)
                    }
                }
            }
        }
    }
}
