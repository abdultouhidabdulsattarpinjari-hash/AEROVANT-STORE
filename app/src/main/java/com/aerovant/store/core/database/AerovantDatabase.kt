package com.aerovant.store.core.database

import android.content.Context
import androidx.room.*
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "download_tasks")
data class DownloadTaskEntity(
    @PrimaryKey val downloadId: String,
    val appId: String,
    val appName: String,
    val packageName: String,
    val versionId: String,
    val versionName: String,
    val versionCode: Int,
    val fileName: String,
    val localPath: String,
    val downloadUrl: String,
    val expectedSha256: String,
    val totalBytes: Long,
    val bytesDownloaded: Long,
    val speedBytesPerSec: Long,
    val status: String, // QUEUED, DOWNLOADING, PAUSED, VERIFYING, COMPLETED, FAILED, CANCELLED
    val errorMessage: String? = null,
    val checksumVerified: Boolean = false,
    val updatedAtMs: Long = System.currentTimeMillis(),
)

@Dao
interface DownloadTaskDao {
    @Query("SELECT * FROM download_tasks ORDER BY updatedAtMs DESC")
    fun observeAll(): Flow<List<DownloadTaskEntity>>

    @Query("SELECT * FROM download_tasks WHERE downloadId = :id LIMIT 1")
    suspend fun getById(id: String): DownloadTaskEntity?

    @Upsert
    suspend fun upsert(task: DownloadTaskEntity)

    @Query("DELETE FROM download_tasks WHERE downloadId = :id")
    suspend fun deleteById(id: String)
}

@Database(entities = [DownloadTaskEntity::class], version = 1, exportSchema = false)
abstract class AerovantDatabase : RoomDatabase() {
    abstract fun downloadTaskDao(): DownloadTaskDao

    companion object {
        @Volatile
        private var instance: AerovantDatabase? = null

        fun getInstance(context: Context): AerovantDatabase {
            return instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    AerovantDatabase::class.java,
                    "aerovant_store.db",
                ).build().also { instance = it }
            }
        }
    }
}
