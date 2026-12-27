package com.aerovant.store.core.network

import com.aerovant.store.BuildConfig
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.*
import java.util.concurrent.TimeUnit

data class UserDto(
    val id: String,
    val email: String,
    val fullName: String,
    val role: String,
    val emailVerified: Boolean = false,
)

data class AuthResponse(
    val user: UserDto,
    val accessToken: String,
    val expiresAt: Long,
)

data class CategoryDto(
    val id: String,
    val slug: String,
    val name: String,
    val description: String?,
    val kind: String,
    val app_count: Int = 0,
)

data class AppSummaryDto(
    val id: String,
    val packageName: String,
    val name: String,
    val shortDescription: String?,
    val description: String,
    val categoryId: String,
    val categoryName: String,
    val categorySlug: String,
    val appType: String,
    val developerId: String,
    val developerName: String,
    val developerVerified: Boolean,
    val iconUrl: String?,
    val bannerUrl: String?,
    val currentVersionId: String?,
    val currentVersionName: String?,
    val currentVersionCode: Int?,
    val fileSizeBytes: Long?,
    val minAndroidSdk: Int?,
    val contentRating: String,
    val privacyPolicyUrl: String,
    val securityStatus: String,
    val isFeatured: Boolean,
    val isTrending: Boolean,
    val downloadCount: Long,
    val averageRating: Double,
    val ratingCount: Int,
    val publishedAt: String?,
)

data class AppVersionDto(
    val id: String,
    val version_name: String,
    val version_code: Int,
    val artifact_type: String,
    val is_directly_installable: Int,
    val file_size_bytes: Long,
    val sha256_checksum: String,
    val signing_cert_sha256: String?,
    val min_android_sdk: Int,
    val target_android_sdk: Int?,
    val supportedAbis: List<String> = emptyList(),
    val declaredPermissions: List<String> = emptyList(),
    val extractedPermissions: List<String> = emptyList(),
    val changelog: String?,
    val published_at: String?,
)

data class AssetDto(val id: String, val asset_type: String, val url: String)
data class ReviewDto(
    val id: String,
    val rating: Int,
    val title: String?,
    val body: String,
    val verified_download: Int,
    val developer_reply: String?,
    val author_name: String,
    val created_at: String,
)

data class BannerDto(val id: String, val title: String, val subtitle: String?, val app_id: String?, val image_url: String?)

data class HomeResponse(
    val banners: List<BannerDto> = emptyList(),
    val featured: List<AppSummaryDto> = emptyList(),
    val trending: List<AppSummaryDto> = emptyList(),
    val newReleases: List<AppSummaryDto> = emptyList(),
    val popularGames: List<AppSummaryDto> = emptyList(),
    val categories: List<CategoryDto> = emptyList(),
    val admobMode: String = "test",
)

data class AppListResponse(val items: List<AppSummaryDto> = emptyList(), val total: Int = 0)
data class CategoriesResponse(val categories: List<CategoryDto> = emptyList())
data class AppDetailResponse(
    val app: AppSummaryDto,
    val currentVersion: AppVersionDto?,
    val screenshots: List<AssetDto> = emptyList(),
    val reviews: List<ReviewDto> = emptyList(),
    val ratingDistribution: Map<String, Int> = emptyMap(),
)
data class DeveloperDetailDto(
    val id: String,
    val developer_name: String,
    val account_type: String,
    val organization_name: String?,
    val website_url: String?,
    val support_email: String,
    val bio: String?,
    val verification_status: String,
)
data class DeveloperDetailResponse(val developer: DeveloperDetailDto, val apps: List<AppSummaryDto> = emptyList())

data class DownloadCreateResponse(
    val downloadId: String,
    val appId: String,
    val packageName: String,
    val versionId: String,
    val versionName: String,
    val versionCode: Int,
    val fileName: String,
    val fileSizeBytes: Long,
    val sha256Checksum: String,
    val signingCertSha256: String?,
    val minAndroidSdk: Int,
    val downloadUrl: String,
)

data class NotificationDto(val id: String, val type: String, val title: String, val body: String, val is_read: Int, val created_at: String)
data class NotificationsResponse(val items: List<NotificationDto> = emptyList())
data class HistoryItemDto(val id: String, val app_id: String, val app_name: String, val version_name: String, val status: String, val total_bytes: Long, val created_at: String)
data class HistoryResponse(val items: List<HistoryItemDto> = emptyList())

data class UpdateItemDto(
    val appId: String,
    val name: String,
    val packageName: String,
    val installedVersionCode: Int,
    val latestVersionId: String,
    val latestVersionName: String,
    val latestVersionCode: Int,
    val fileSizeBytes: Long,
    val sha256Checksum: String,
    val signatureCompatible: Boolean?,
    val changelog: String?,
)
data class UpdatesResponse(val updates: List<UpdateItemDto> = emptyList())

data class MeResponse(val user: UserDto? = null)
data class StatusResponse(
    val ok: Boolean? = null,
    val verified: Boolean? = null,
    val cancelled: Boolean? = null,
    val saved: Boolean? = null,
    val removed: Boolean? = null,
    val status: String? = null,
    val reportId: String? = null,
)
data class InstalledPackageRequest(
    val packageName: String,
    val versionCode: Long,
    val signingCertSha256: String = "",
)
data class UpdateCheckRequest(val installedPackages: List<InstalledPackageRequest>)
data class CreateDownloadRequest(
    val appId: String,
    val versionId: String? = null,
    val clientAndroidSdk: Int? = null,
)
data class PostReviewRequest(
    val rating: Int,
    val body: String,
    val title: String? = null,
)
data class ReportAppRequest(
    val targetType: String,
    val reason: String,
    val details: String,
)
data class VerifyDownloadRequest(val sha256: String)

interface AerovantApiService {
    @POST("auth/register")
    suspend fun register(@Body body: Map<String, String>): AuthResponse

    @POST("auth/login")
    suspend fun login(@Body body: Map<String, String>): AuthResponse

    @POST("auth/google")
    suspend fun googleSignIn(@Body body: Map<String, String>): AuthResponse

    @POST("auth/logout")
    suspend fun logout(): StatusResponse

    @GET("auth/me")
    suspend fun me(): MeResponse

    @DELETE("auth/account")
    suspend fun deleteAccount(): StatusResponse

    @GET("store/home")
    suspend fun getHome(): HomeResponse

    @GET("store/categories")
    suspend fun getCategories(): CategoriesResponse

    @GET("store/apps")
    suspend fun getApps(
        @Query("category") category: String? = null,
        @Query("sort") sort: String? = null,
        @Query("type") type: String? = null,
        @Query("q") query: String? = null,
    ): AppListResponse

    @GET("store/games")
    suspend fun getGames(@Query("sort") sort: String? = "popular"): AppListResponse

    @GET("store/search")
    suspend fun search(
        @Query("q") query: String,
        @Query("type") type: String? = null,
        @Query("category") category: String? = null,
        @Query("sort") sort: String? = null,
    ): AppListResponse

    @GET("store/apps/{id}")
    suspend fun getAppDetail(@Path("id") appId: String): AppDetailResponse

    @GET("store/developers/{id}")
    suspend fun getDeveloper(@Path("id") developerId: String): DeveloperDetailResponse

    @POST("store/apps/{id}/reviews")
    suspend fun postReview(@Path("id") appId: String, @Body body: PostReviewRequest): StatusResponse

    @POST("store/apps/{id}/report")
    suspend fun reportApp(@Path("id") appId: String, @Body body: ReportAppRequest): StatusResponse

    @GET("store/wishlist")
    suspend fun getWishlist(): AppListResponse

    @POST("store/wishlist/{id}")
    suspend fun addToWishlist(@Path("id") appId: String): StatusResponse

    @DELETE("store/wishlist/{id}")
    suspend fun removeFromWishlist(@Path("id") appId: String): StatusResponse

    @GET("store/notifications")
    suspend fun getNotifications(): NotificationsResponse

    @POST("store/notifications/{id}/read")
    suspend fun markNotificationRead(@Path("id") id: String): StatusResponse

    @GET("store/history")
    suspend fun getDownloadHistory(): HistoryResponse

    @POST("store/updates/check")
    suspend fun checkUpdates(@Body body: UpdateCheckRequest): UpdatesResponse

    @POST("downloads/create")
    suspend fun createDownload(@Body body: CreateDownloadRequest): DownloadCreateResponse

    @POST("downloads/{id}/verify")
    suspend fun verifyDownload(@Path("id") downloadId: String, @Body body: VerifyDownloadRequest): StatusResponse

    @POST("downloads/{id}/cancel")
    suspend fun cancelDownload(@Path("id") downloadId: String): StatusResponse
}

object ApiClient {
    fun create(tokenManager: TokenManager): AerovantApiService {
        val logging = HttpLoggingInterceptor().apply {
            level = if (BuildConfig.DEBUG) HttpLoggingInterceptor.Level.BASIC else HttpLoggingInterceptor.Level.NONE
        }
        val okHttp = OkHttpClient.Builder()
            .connectTimeout(6, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .addInterceptor { chain ->
                val reqBuilder = chain.request().newBuilder()
                tokenManager.accessToken?.let { token ->
                    reqBuilder.header("Authorization", "Bearer $token")
                }
                chain.proceed(reqBuilder.build())
            }
            .addInterceptor(logging)
            .build()

        val baseUrl = tokenManager.apiBaseUrl
        return Retrofit.Builder()
            .baseUrl(baseUrl)
            .client(okHttp)
            .addConverterFactory(GsonConverterFactory.create())
            .build()
            .create(AerovantApiService::class.java)
    }
}
