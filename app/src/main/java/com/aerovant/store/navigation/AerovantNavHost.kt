package com.aerovant.store.navigation

import android.app.Activity
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.navigation.NavType
import androidx.navigation.compose.*
import androidx.navigation.navArgument
import com.aerovant.store.AppContainer
import com.aerovant.store.BuildConfig
import com.aerovant.store.auth.*
import com.aerovant.store.categories.CategoriesScreen
import com.aerovant.store.core.designsystem.ThemeMode
import com.aerovant.store.details.*
import com.aerovant.store.downloads.*
import com.aerovant.store.home.*
import com.aerovant.store.notifications.NotificationCenterScreen
import com.aerovant.store.profile.*
import com.aerovant.store.search.*
import com.aerovant.store.settings.*
import com.aerovant.store.updates.*
import com.aerovant.store.wishlist.WishlistScreen

@Composable
fun AerovantNavHost(
    container: AppContainer,
    activity: Activity,
    themeMode: ThemeMode,
    onThemeChange: (ThemeMode) -> Unit,
) {
    val navController = rememberNavController()
    val backStack by navController.currentBackStackEntryAsState()
    val currentRoute = backStack?.destination?.route
    val showBottomBar = currentRoute in AerovantBottomNavItems.map { it.route }

    var searchType by remember { mutableStateOf<String?>(null) }
    var searchSort by remember { mutableStateOf("latest") }

    Scaffold(
        bottomBar = {
            if (showBottomBar) {
                NavigationBar {
                    AerovantBottomNavItems.forEach { item ->
                        NavigationBarItem(
                            selected = currentRoute == item.route,
                            onClick = {
                                navController.navigate(item.route) {
                                    popUpTo(AerovantRoutes.HOME) { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = { Icon(item.icon, contentDescription = item.label) },
                            label = { Text(item.label) },
                        )
                    }
                }
            }
        },
    ) { innerPadding ->
        NavHost(
            navController = navController,
            startDestination = AerovantRoutes.SPLASH,
            modifier = Modifier.padding(innerPadding),
        ) {
            composable(AerovantRoutes.SPLASH) {
                SplashScreen(container) { hasToken, seenOnboarding ->
                    val dest = when {
                        hasToken -> AerovantRoutes.HOME
                        !seenOnboarding -> AerovantRoutes.ONBOARDING
                        else -> AerovantRoutes.LOGIN
                    }
                    navController.navigate(dest) { popUpTo(AerovantRoutes.SPLASH) { inclusive = true } }
                }
            }
            composable(AerovantRoutes.ONBOARDING) {
                OnboardingScreen {
                    container.tokenManager.onboardingComplete = true
                    navController.navigate(AerovantRoutes.LOGIN) { popUpTo(AerovantRoutes.ONBOARDING) { inclusive = true } }
                }
            }
            composable(AerovantRoutes.LOGIN) {
                LoginScreen(
                    onEmailLogin = { navController.navigate(AerovantRoutes.EMAIL_SIGN_IN) },
                    onGoogleLogin = { navController.navigate(AerovantRoutes.GOOGLE_SIGN_IN) },
                    onRegister = { navController.navigate(AerovantRoutes.REGISTER) },
                    onContinueGuest = { navController.navigate(AerovantRoutes.HOME) { popUpTo(AerovantRoutes.LOGIN) { inclusive = true } } },
                )
            }
            composable(AerovantRoutes.EMAIL_SIGN_IN) {
                EmailSignInScreen(
                    container = container,
                    onSignedIn = { navController.navigate(AerovantRoutes.HOME) { popUpTo(AerovantRoutes.LOGIN) { inclusive = true } } },
                    onBack = { navController.popBackStack() },
                )
            }
            composable(AerovantRoutes.GOOGLE_SIGN_IN) {
                GoogleSignInScreen(
                    container = container,
                    onSignedIn = { navController.navigate(AerovantRoutes.HOME) { popUpTo(AerovantRoutes.LOGIN) { inclusive = true } } },
                    onBack = { navController.popBackStack() },
                )
            }
            composable(AerovantRoutes.REGISTER) {
                RegisterScreen(
                    container = container,
                    onRegistered = { navController.navigate(AerovantRoutes.HOME) { popUpTo(AerovantRoutes.LOGIN) { inclusive = true } } },
                    onBack = { navController.popBackStack() },
                )
            }
            composable(AerovantRoutes.HOME) {
                HomeDashboardScreen(
                    container = container,
                    onSearchClick = { navController.navigate(AerovantRoutes.SEARCH) },
                    onAppClick = { navController.navigate(AerovantRoutes.appDetails(it)) },
                    onSeeAllTrending = { navController.navigate(AerovantRoutes.TRENDING) },
                    onSeeAllFeatured = { navController.navigate(AerovantRoutes.FEATURED) },
                    onSeeAllNew = { navController.navigate(AerovantRoutes.NEW_RELEASES) },
                    onCategoriesClick = { navController.navigate(AerovantRoutes.CATEGORIES) },
                    onDownloadsClick = { navController.navigate(AerovantRoutes.DOWNLOAD_MANAGER) },
                )
            }
            composable(AerovantRoutes.TRENDING) {
                FilteredAppListScreen("Trending Apps", container, sort = "trending", onBack = { navController.popBackStack() }) { navController.navigate(AerovantRoutes.appDetails(it)) }
            }
            composable(AerovantRoutes.FEATURED) {
                FilteredAppListScreen("Featured Apps", container, sort = "popular", onBack = { navController.popBackStack() }) { navController.navigate(AerovantRoutes.appDetails(it)) }
            }
            composable(AerovantRoutes.NEW_RELEASES) {
                FilteredAppListScreen("New Releases", container, sort = "latest", onBack = { navController.popBackStack() }) { navController.navigate(AerovantRoutes.appDetails(it)) }
            }
            composable(AerovantRoutes.POPULAR_GAMES) {
                FilteredAppListScreen("Popular Games", container, appType = "GAME", sort = "popular") { navController.navigate(AerovantRoutes.appDetails(it)) }
            }
            composable(AerovantRoutes.APPS_HUB) {
                FilteredAppListScreen("Apps", container, appType = "APP", sort = "popular") { navController.navigate(AerovantRoutes.appDetails(it)) }
            }
            composable(AerovantRoutes.CATEGORIES) {
                CategoriesScreen(
                    container = container,
                    onCategoryClick = { slug, name -> navController.navigate(AerovantRoutes.categoryApps(slug, name)) },
                    onBack = { navController.popBackStack() },
                )
            }
            composable(
                AerovantRoutes.CATEGORY_APPS,
                arguments = listOf(navArgument("slug") { type = NavType.StringType }, navArgument("name") { type = NavType.StringType }),
            ) { entry ->
                val slug = entry.arguments?.getString("slug") ?: ""
                val name = entry.arguments?.getString("name") ?: "Category"
                FilteredAppListScreen(name, container, categorySlug = slug, onBack = { navController.popBackStack() }) { navController.navigate(AerovantRoutes.appDetails(it)) }
            }
            composable(AerovantRoutes.SEARCH) {
                SearchScreen(
                    container = container,
                    onAppClick = { navController.navigate(AerovantRoutes.appDetails(it)) },
                    onOpenFilters = { navController.navigate(AerovantRoutes.SEARCH_FILTERS) },
                    selectedType = searchType,
                    selectedSort = searchSort,
                    onBack = { navController.popBackStack() },
                )
            }
            composable(AerovantRoutes.SEARCH_FILTERS) {
                SearchFiltersScreen(
                    currentType = searchType,
                    currentSort = searchSort,
                    onApply = { t, s -> searchType = t; searchSort = s; navController.popBackStack() },
                    onBack = { navController.popBackStack() },
                )
            }
            composable(AerovantRoutes.APP_DETAILS, arguments = listOf(navArgument("appId") { type = NavType.StringType })) { entry ->
                AppDetailsScreen(
                    appId = entry.arguments?.getString("appId") ?: "",
                    container = container,
                    activity = activity,
                    onDeveloperClick = { navController.navigate(AerovantRoutes.developerDetails(it)) },
                    onReviewsClick = { navController.navigate(AerovantRoutes.reviews(it)) },
                    onScreenshotsClick = { navController.navigate(AerovantRoutes.screenshots(it)) },
                    onDownloadStarted = { navController.navigate(AerovantRoutes.downloadProgress(it)) },
                    onBack = { navController.popBackStack() },
                )
            }
            composable(AerovantRoutes.DEVELOPER_DETAILS, arguments = listOf(navArgument("developerId") { type = NavType.StringType })) { entry ->
                DeveloperDetailsScreen(
                    developerId = entry.arguments?.getString("developerId") ?: "",
                    container = container,
                    onAppClick = { navController.navigate(AerovantRoutes.appDetails(it)) },
                    onBack = { navController.popBackStack() },
                )
            }
            composable(AerovantRoutes.REVIEWS, arguments = listOf(navArgument("appId") { type = NavType.StringType })) { entry ->
                RatingsAndReviewsScreen(entry.arguments?.getString("appId") ?: "", container) { navController.popBackStack() }
            }
            composable(AerovantRoutes.SCREENSHOTS, arguments = listOf(navArgument("appId") { type = NavType.StringType })) { entry ->
                ScreenshotsGalleryScreen(entry.arguments?.getString("appId") ?: "", container) { navController.popBackStack() }
            }
            composable(AerovantRoutes.DOWNLOAD_MANAGER) {
                DownloadManagerScreen(
                    container = container,
                    onProgressClick = { navController.navigate(AerovantRoutes.downloadProgress(it)) },
                    onCompletedClick = { navController.navigate(AerovantRoutes.COMPLETED_DOWNLOADS) },
                    onBack = { navController.popBackStack() },
                )
            }
            composable(AerovantRoutes.DOWNLOAD_PROGRESS, arguments = listOf(navArgument("downloadId") { type = NavType.StringType })) { entry ->
                DownloadProgressScreen(entry.arguments?.getString("downloadId") ?: "", container) { navController.popBackStack() }
            }
            composable(AerovantRoutes.COMPLETED_DOWNLOADS) {
                CompletedDownloadsScreen(container, { navController.navigate(AerovantRoutes.downloadProgress(it)) }) { navController.popBackStack() }
            }
            composable(AerovantRoutes.UPDATES) {
                AppUpdatesScreen(
                    container = container,
                    onOpenInstalled = { navController.navigate(AerovantRoutes.INSTALLED_APPS) },
                    onDownloadStarted = { navController.navigate(AerovantRoutes.downloadProgress(it)) },
                )
            }
            composable(AerovantRoutes.INSTALLED_APPS) {
                InstalledAppsScreen { navController.popBackStack() }
            }
            composable(AerovantRoutes.WISHLIST) {
                WishlistScreen(container, { navController.navigate(AerovantRoutes.appDetails(it)) }) { navController.popBackStack() }
            }
            composable(AerovantRoutes.PROFILE) {
                UserProfileScreen(
                    container = container,
                    onWishlistClick = { navController.navigate(AerovantRoutes.WISHLIST) },
                    onNotificationsClick = { navController.navigate(AerovantRoutes.NOTIFICATIONS) },
                    onHistoryClick = { navController.navigate(AerovantRoutes.DOWNLOAD_HISTORY) },
                    onDownloadsClick = { navController.navigate(AerovantRoutes.DOWNLOAD_MANAGER) },
                    onSettingsClick = { navController.navigate(AerovantRoutes.SETTINGS) },
                    onLoginClick = { navController.navigate(AerovantRoutes.LOGIN) },
                    onSignedOut = { navController.navigate(AerovantRoutes.LOGIN) { popUpTo(AerovantRoutes.HOME) { inclusive = true } } },
                )
            }
            composable(AerovantRoutes.NOTIFICATIONS) {
                NotificationCenterScreen(container) { navController.popBackStack() }
            }
            composable(AerovantRoutes.DOWNLOAD_HISTORY) {
                DownloadHistoryScreen(container) { navController.popBackStack() }
            }
            composable(AerovantRoutes.SETTINGS) {
                SettingsScreen(
                    container = container,
                    themeMode = themeMode,
                    onThemeChange = onThemeChange,
                    onPrivacyClick = { navController.navigate(AerovantRoutes.PRIVACY_POLICY) },
                    onTermsClick = { navController.navigate(AerovantRoutes.TERMS) },
                    onHelpClick = { navController.navigate(AerovantRoutes.HELP) },
                    onAboutClick = { navController.navigate(AerovantRoutes.ABOUT) },
                    onAccountDeleted = { navController.navigate(AerovantRoutes.LOGIN) { popUpTo(AerovantRoutes.HOME) { inclusive = true } } },
                    onBack = { navController.popBackStack() },
                )
            }
            composable(AerovantRoutes.PRIVACY_POLICY) {
                LegalDocumentScreen("Privacy Policy", listOf(
                    "AEROVANT Store collects only the minimum account and download metadata necessary to operate the marketplace, prevent abuse, and verify APK integrity.",
                    "Authentication tokens are encrypted locally via Android EncryptedSharedPreferences. Users may request data or account deletion at any time from Settings.",
                    "Google AdMob operates exclusively in TEST MODE during development; no production tracking or real ad impressions are generated.",
                )) { navController.popBackStack() }
            }
            composable(AerovantRoutes.TERMS) {
                LegalDocumentScreen("Terms and Conditions", listOf(
                    "All applications distributed through AEROVANT Store must be submitted by verified developers and manually approved by administrators before publication.",
                    "Malware, counterfeit binaries, copyright infringement, and deceptive metadata are strictly prohibited. Reports trigger immediate review and suspension when warranted.",
                    "Android installation permissions are always enforced by the Android OS; AEROVANT Store never installs packages silently.",
                )) { navController.popBackStack() }
            }
            composable(AerovantRoutes.HELP) {
                LegalDocumentScreen("Help and Support", listOf(
                    "Downloads failing? Confirm network connectivity and retry from the Download Manager. Corrupted APKs are automatically deleted on SHA-256 mismatch.",
                    "Unable to install? Grant 'Install unknown apps' permission for AEROVANT Store in Android Settings when prompted.",
                    "Developers: register and inspect submission security scans through the AEROVANT Developer Portal.",
                )) { navController.popBackStack() }
            }
            composable(AerovantRoutes.ABOUT) {
                LegalDocumentScreen("About AEROVANT Store", listOf(
                    "Version: ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})",
                    "API Endpoint: ${BuildConfig.API_BASE_URL}",
                    "AEROVANT Store is an original, security-first Android app marketplace powered by server-side APK validation, SHA-256 integrity checks, and mandatory human admin approval.",
                )) { navController.popBackStack() }
            }
        }
    }
}
