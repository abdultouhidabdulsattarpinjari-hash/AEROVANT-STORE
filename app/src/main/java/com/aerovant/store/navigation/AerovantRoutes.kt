package com.aerovant.store.navigation

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.ui.graphics.vector.ImageVector

/**
 * All 32 required AEROVANT Store screens.
 */
object AerovantRoutes {
    const val SPLASH = "splash"
    const val ONBOARDING = "onboarding"
    const val LOGIN = "login"
    const val GOOGLE_SIGN_IN = "google_sign_in"
    const val EMAIL_SIGN_IN = "email_sign_in"
    const val REGISTER = "register"

    const val HOME = "home"
    const val TRENDING = "trending"
    const val FEATURED = "featured"
    const val NEW_RELEASES = "new_releases"
    const val POPULAR_GAMES = "games"
    const val APPS_HUB = "apps"
    const val CATEGORIES = "categories"
    const val CATEGORY_APPS = "category/{slug}/{name}"
    const val SEARCH = "search"
    const val SEARCH_FILTERS = "search_filters"

    const val APP_DETAILS = "app/{appId}"
    const val DEVELOPER_DETAILS = "developer/{developerId}"
    const val REVIEWS = "reviews/{appId}"
    const val SCREENSHOTS = "screenshots/{appId}"

    const val DOWNLOAD_MANAGER = "downloads"
    const val DOWNLOAD_PROGRESS = "download_progress/{downloadId}"
    const val COMPLETED_DOWNLOADS = "completed_downloads"

    const val UPDATES = "updates"
    const val INSTALLED_APPS = "installed_apps"
    const val WISHLIST = "wishlist"
    const val PROFILE = "profile"
    const val NOTIFICATIONS = "notifications"
    const val DOWNLOAD_HISTORY = "download_history"
    const val SETTINGS = "settings"
    const val PRIVACY_POLICY = "privacy_policy"
    const val TERMS = "terms"
    const val HELP = "help"
    const val ABOUT = "about"

    fun categoryApps(slug: String, name: String) = "category/$slug/$name"
    fun appDetails(appId: String) = "app/$appId"
    fun developerDetails(developerId: String) = "developer/$developerId"
    fun reviews(appId: String) = "reviews/$appId"
    fun screenshots(appId: String) = "screenshots/$appId"
    fun downloadProgress(downloadId: String) = "download_progress/$downloadId"
}

data class BottomNavItem(val route: String, val label: String, val icon: ImageVector)

val AerovantBottomNavItems = listOf(
    BottomNavItem(AerovantRoutes.HOME, "Home", Icons.Default.Home),
    BottomNavItem(AerovantRoutes.POPULAR_GAMES, "Games", Icons.Default.SportsEsports),
    BottomNavItem(AerovantRoutes.APPS_HUB, "Apps", Icons.Default.Apps),
    BottomNavItem(AerovantRoutes.UPDATES, "Updates", Icons.Default.SystemUpdate),
    BottomNavItem(AerovantRoutes.PROFILE, "Profile", Icons.Default.Person),
)
