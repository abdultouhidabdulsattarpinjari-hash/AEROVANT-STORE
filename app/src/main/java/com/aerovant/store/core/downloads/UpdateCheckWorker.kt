package com.aerovant.store.core.downloads

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.aerovant.store.core.network.ApiClient
import com.aerovant.store.core.network.InstalledPackageRequest
import com.aerovant.store.core.network.TokenManager
import com.aerovant.store.core.network.UpdateCheckRequest
import com.aerovant.store.core.security.ApkSecurityVerifier

class UpdateCheckWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        return try {
            val api = ApiClient.create(TokenManager(applicationContext))
            val installed = ApkSecurityVerifier.listInstalledApps(applicationContext).map {
                InstalledPackageRequest(
                    packageName = it.packageName,
                    versionCode = it.versionCode,
                    signingCertSha256 = it.signingCertSha256 ?: "",
                )
            }
            api.checkUpdates(UpdateCheckRequest(installedPackages = installed))
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }
}
