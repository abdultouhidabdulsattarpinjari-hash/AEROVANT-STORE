package com.aerovant.store

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.aerovant.store.core.ads.AdManager
import com.aerovant.store.core.database.AerovantDatabase
import com.aerovant.store.core.downloads.RealApkDownloader
import com.aerovant.store.core.downloads.UpdateCheckWorker
import com.aerovant.store.core.network.AerovantApiService
import com.aerovant.store.core.network.ApiClient
import com.aerovant.store.core.network.TokenManager
import java.util.concurrent.TimeUnit

class AppContainer(application: Application) {
    val tokenManager = TokenManager(application)
    val database: AerovantDatabase = AerovantDatabase.getInstance(application)

    @Volatile
    var api: AerovantApiService = ApiClient.create(tokenManager)
        private set

    @Volatile
    var downloader = RealApkDownloader(application, database.downloadTaskDao(), api)
        private set

    private val app = application

    fun updateApiBaseUrl(newUrl: String): Boolean {
        val cleaned = newUrl.trim()
        if (!cleaned.startsWith("https://") && !cleaned.startsWith("http://")) return false
        tokenManager.apiBaseUrl = cleaned
        api = ApiClient.create(tokenManager)
        downloader = RealApkDownloader(app, database.downloadTaskDao(), api)
        return true
    }
}

class AerovantApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        AdManager.initialize(this)
        createNotificationChannels()
        scheduleUpdateChecks()
    }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(
                NotificationChannel("downloads", getString(R.string.notification_channel_downloads), NotificationManager.IMPORTANCE_LOW)
            )
            nm.createNotificationChannel(
                NotificationChannel("approvals", getString(R.string.notification_channel_approvals), NotificationManager.IMPORTANCE_DEFAULT)
            )
        }
    }

    private fun scheduleUpdateChecks() {
        val work = PeriodicWorkRequestBuilder<UpdateCheckWorker>(12, TimeUnit.HOURS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(this).enqueueUniquePeriodicWork(
            "aerovant_update_check",
            ExistingPeriodicWorkPolicy.KEEP,
            work,
        )
    }
}
