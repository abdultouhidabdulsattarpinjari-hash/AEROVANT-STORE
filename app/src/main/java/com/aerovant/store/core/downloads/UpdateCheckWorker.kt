package com.aerovant.store.core.downloads

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.aerovant.store.core.network.ApiClient
import com.aerovant.store.core.network.TokenManager
import com.aerovant.store.core.security.ApkSecurityVerifier

class UpdateCheckWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        return try {
            val api = ApiClient.create(TokenManager(applicationContext))
            val installed = ApkSecurityVerifier.listInstalledApps(applicationContext).map {
                mapOf(
                    "packageName" to it.packageName,
                    "versionCode" to it.versionCode,
                    "signingCertSha256" to (it.signingCertSha256 ?: ""),
                )
            }
            api.checkUpdates(mapOf("installedPackages" to installed))
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }
}
