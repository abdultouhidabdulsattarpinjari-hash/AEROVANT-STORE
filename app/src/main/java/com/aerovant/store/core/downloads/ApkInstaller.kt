package com.aerovant.store.core.downloads

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.aerovant.store.core.security.ApkSecurityVerifier
import java.io.File

sealed class InstallLaunchResult {
    data object LaunchedInstaller : InstallLaunchResult()
    data object NeedsUnknownSourcesPermission : InstallLaunchResult()
    data class Error(val message: String) : InstallLaunchResult()
}

/**
 * Hands verified APKs to Android's OFFICIAL Package Installer via FileProvider.
 * Never bypasses Android permissions and never installs silently.
 */
object ApkInstaller {
    fun launchOfficialInstaller(context: Context, apkPath: String, expectedPackage: String, expectedSha256: String): InstallLaunchResult {
        val file = File(apkPath)
        if (!file.exists()) return InstallLaunchResult.Error("APK file not found on device. Please download again.")

        // Re-verify checksum before invoking system installer
        if (!ApkSecurityVerifier.verifyChecksum(file, expectedSha256)) {
            return InstallLaunchResult.Error("Integrity check failed: SHA-256 mismatch. Installation blocked.")
        }

        if (!ApkSecurityVerifier.verifyArchivePackageIdentity(context, file, expectedPackage)) {
            return InstallLaunchResult.Error("Package identity mismatch. Installation blocked.")
        }

        // Check Android 8+ unknown app installs permission
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            return InstallLaunchResult.NeedsUnknownSourcesPermission
        }

        return try {
            val contentUri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(contentUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            InstallLaunchResult.LaunchedInstaller
        } catch (e: Exception) {
            InstallLaunchResult.Error("Failed to open Android Package Installer: ${e.message}")
        }
    }

    fun openUnknownSourcesSettings(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        }
    }
}
