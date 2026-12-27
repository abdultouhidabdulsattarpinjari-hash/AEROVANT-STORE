package com.aerovant.store.core.downloads

import android.content.Context
import com.aerovant.store.core.database.DownloadTaskDao
import com.aerovant.store.core.database.DownloadTaskEntity
import com.aerovant.store.core.network.AerovantApiService
import com.aerovant.store.core.network.DownloadCreateResponse
import com.aerovant.store.core.network.VerifyDownloadRequest
import com.aerovant.store.core.security.ApkSecurityVerifier
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.ConcurrentHashMap

/**
 * REAL APK downloader using OkHttp byte streaming with HTTP Range pause/resume,
 * actual bytes/sec throughput calculation, and mandatory SHA-256 verification.
 * Zero simulated progress.
 */
class RealApkDownloader(
    private val context: Context,
    private val dao: DownloadTaskDao,
    private val api: AerovantApiService,
) {
    private val http = OkHttpClient.Builder().build()
    private val cancelledIds = ConcurrentHashMap.newKeySet<String>()
    private val pausedIds = ConcurrentHashMap.newKeySet<String>()

    private fun downloadsDir(): File = File(context.filesDir, "downloads").apply { mkdirs() }

    suspend fun startOrResume(
        appName: String,
        meta: DownloadCreateResponse,
        onCompleted: () -> Unit = {},
    ) = withContext(Dispatchers.IO) {
        val targetFile = File(downloadsDir(), "${meta.downloadId}_${meta.fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_")}")
        val existingBytes = if (targetFile.exists()) targetFile.length() else 0L
        cancelledIds.remove(meta.downloadId)
        pausedIds.remove(meta.downloadId)

        var entity = DownloadTaskEntity(
            downloadId = meta.downloadId,
            appId = meta.appId,
            appName = appName,
            packageName = meta.packageName,
            versionId = meta.versionId,
            versionName = meta.versionName,
            versionCode = meta.versionCode,
            fileName = meta.fileName,
            localPath = targetFile.absolutePath,
            downloadUrl = meta.downloadUrl,
            expectedSha256 = meta.sha256Checksum,
            totalBytes = meta.fileSizeBytes,
            bytesDownloaded = existingBytes,
            speedBytesPerSec = 0L,
            status = "DOWNLOADING",
        )
        dao.upsert(entity)

        try {
            val reqBuilder = Request.Builder().url(meta.downloadUrl)
            if (existingBytes in 1 until meta.fileSizeBytes) {
                reqBuilder.header("Range", "bytes=$existingBytes-")
            }
            val response = http.newCall(reqBuilder.build()).execute()
            if (!response.isSuccessful) {
                entity = entity.copy(status = "FAILED", errorMessage = "Server returned HTTP ${response.code}", updatedAtMs = System.currentTimeMillis())
                dao.upsert(entity)
                return@withContext
            }

            val append = response.code == 206 && existingBytes > 0L
            var downloaded = if (append) existingBytes else 0L
            val body = response.body ?: throw IllegalStateException("Empty download response body")

            var windowStart = System.currentTimeMillis()
            var windowBytes = 0L

            FileOutputStream(targetFile, append).use { out ->
                body.byteStream().use { input ->
                    val buffer = ByteArray(32 * 1024)
                    var read = input.read(buffer)
                    while (read != -1) {
                        if (cancelledIds.contains(meta.downloadId)) {
                            targetFile.delete()
                            dao.upsert(entity.copy(status = "CANCELLED", bytesDownloaded = downloaded, speedBytesPerSec = 0L, updatedAtMs = System.currentTimeMillis()))
                            runCatching { api.cancelDownload(meta.downloadId) }
                            return@withContext
                        }
                        if (pausedIds.contains(meta.downloadId)) {
                            dao.upsert(entity.copy(status = "PAUSED", bytesDownloaded = downloaded, speedBytesPerSec = 0L, updatedAtMs = System.currentTimeMillis()))
                            return@withContext
                        }
                        out.write(buffer, 0, read)
                        downloaded += read
                        windowBytes += read

                        val now = System.currentTimeMillis()
                        val elapsed = now - windowStart
                        if (elapsed >= 250L) {
                            val speed = (windowBytes * 1000L) / elapsed
                            entity = entity.copy(bytesDownloaded = downloaded, speedBytesPerSec = speed, status = "DOWNLOADING", updatedAtMs = now)
                            dao.upsert(entity)
                            windowStart = now
                            windowBytes = 0L
                        }
                        read = input.read(buffer)
                    }
                }
            }

            // Mandatory integrity verification
            entity = entity.copy(status = "VERIFYING", bytesDownloaded = downloaded, speedBytesPerSec = 0L, updatedAtMs = System.currentTimeMillis())
            dao.upsert(entity)

            val actualSha256 = ApkSecurityVerifier.computeSha256(targetFile)
            val hashMatches = actualSha256.equals(meta.sha256Checksum, ignoreCase = true)
            val packageMatches = ApkSecurityVerifier.verifyArchivePackageIdentity(context, targetFile, meta.packageName)

            if (!hashMatches) {
                targetFile.delete()
                runCatching { api.verifyDownload(meta.downloadId, VerifyDownloadRequest(sha256 = actualSha256)) }
                dao.upsert(entity.copy(status = "FAILED", errorMessage = "SHA-256 checksum mismatch — download deleted for safety", updatedAtMs = System.currentTimeMillis()))
                return@withContext
            }

            if (!packageMatches) {
                targetFile.delete()
                dao.upsert(entity.copy(status = "FAILED", errorMessage = "APK package identity mismatch — download deleted", updatedAtMs = System.currentTimeMillis()))
                return@withContext
            }

            runCatching { api.verifyDownload(meta.downloadId, VerifyDownloadRequest(sha256 = actualSha256)) }
            dao.upsert(entity.copy(status = "COMPLETED", checksumVerified = true, updatedAtMs = System.currentTimeMillis()))
            onCompleted()
        } catch (ce: CancellationException) {
            dao.upsert(entity.copy(status = "PAUSED", speedBytesPerSec = 0L, updatedAtMs = System.currentTimeMillis()))
            throw ce
        } catch (e: Exception) {
            dao.upsert(entity.copy(status = "FAILED", speedBytesPerSec = 0L, errorMessage = e.message ?: "Download error", updatedAtMs = System.currentTimeMillis()))
        }
    }

    fun pause(downloadId: String) { pausedIds.add(downloadId) }
    fun cancel(downloadId: String) { cancelledIds.add(downloadId) }
}
