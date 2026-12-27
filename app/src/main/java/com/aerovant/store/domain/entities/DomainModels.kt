package com.aerovant.store.domain.entities

data class MarketplaceApp(
    val id: String,
    val packageName: String,
    val name: String,
    val developerName: String,
    val developerVerified: Boolean,
    val categoryName: String,
    val versionName: String?,
    val versionCode: Int?,
    val downloadCount: Long,
    val averageRating: Double,
    val securityStatus: String,
)
