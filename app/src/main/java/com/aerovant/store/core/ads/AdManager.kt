package com.aerovant.store.core.ads

import android.app.Activity
import android.content.Context
import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.aerovant.store.core.designsystem.AerovantBadge
import com.aerovant.store.core.designsystem.AerovantColors
import com.aerovant.store.core.designsystem.GlassCard
import com.google.android.gms.ads.*
import com.google.android.gms.ads.interstitial.InterstitialAd
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback
import com.google.android.gms.ads.nativead.NativeAd

/**
 * Centralized Google AdMob Manager — STRICTLY configured with official Google TEST ad unit IDs.
 * Never blocks essential downloads or installations; enforces frequency cap on completion interstitials.
 */
object AdManager {
    const val TEST_APP_ID = "ca-app-pub-3940256099942544~3347511713"
    const val TEST_BANNER_ID = "ca-app-pub-3940256099942544/6300978111"
    const val TEST_ADAPTIVE_BANNER_ID = "ca-app-pub-3940256099942544/9214589741"
    const val TEST_NATIVE_ID = "ca-app-pub-3940256099942544/2247696110"
    const val TEST_INTERSTITIAL_ID = "ca-app-pub-3940256099942544/1033173712"

    private var initialized = false
    private var completionInterstitial: InterstitialAd? = null
    private var lastInterstitialShownMs: Long = 0L
    private const val MIN_INTERSTITIAL_GAP_MS = 180_000L // 3 min cooldown (never before every download!)

    fun initialize(context: Context, testDeviceIds: List<String> = listOf(AdRequest.DEVICE_ID_EMULATOR)) {
        if (initialized) return
        initialized = true
        MobileAds.setRequestConfiguration(
            RequestConfiguration.Builder()
                .setTestDeviceIds(testDeviceIds)
                .build()
        )
        MobileAds.initialize(context) {
            preloadDownloadCompletionInterstitial(context)
        }
    }

    fun preloadDownloadCompletionInterstitial(context: Context) {
        InterstitialAd.load(
            context,
            TEST_INTERSTITIAL_ID,
            AdRequest.Builder().build(),
            object : InterstitialAdLoadCallback() {
                override fun onAdLoaded(ad: InterstitialAd) {
                    completionInterstitial = ad
                }

                override fun onAdFailedToLoad(error: LoadAdError) {
                    completionInterstitial = null
                }
            },
        )
    }

    /**
     * Shows interstitial ONLY after a download has completed (never blocks downloading or installing).
     */
    fun maybeShowDownloadCompletionInterstitial(activity: Activity, eligibleForAds: Boolean = true) {
        if (!eligibleForAds) return
        val now = System.currentTimeMillis()
        if (now - lastInterstitialShownMs < MIN_INTERSTITIAL_GAP_MS) return
        val ad = completionInterstitial ?: run {
            preloadDownloadCompletionInterstitial(activity)
            return
        }
        lastInterstitialShownMs = now
        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdDismissedFullScreenContent() {
                completionInterstitial = null
                preloadDownloadCompletionInterstitial(activity)
            }

            override fun onAdFailedToShowFullScreenContent(err: AdError) {
                completionInterstitial = null
            }
        }
        ad.show(activity)
    }
}

@Composable
fun AerovantTestBannerAd(modifier: Modifier = Modifier, placementName: String) {
    Column(modifier = modifier.fillMaxWidth().padding(vertical = 6.dp)) {
        AerovantBadge(text = "Ad · Test ($placementName)", color = AerovantColors.Warning)
        Spacer(Modifier.height(4.dp))
        AndroidView(
            modifier = Modifier.fillMaxWidth().height(54.dp),
            factory = { ctx ->
                AdView(ctx).apply {
                    setAdSize(AdSize.BANNER)
                    adUnitId = AdManager.TEST_BANNER_ID
                    loadAd(AdRequest.Builder().build())
                }
            },
        )
    }
}

@Composable
fun AerovantTestNativeAdCard(modifier: Modifier = Modifier, placementName: String) {
    var nativeAd by remember { mutableStateOf<NativeAd?>(null) }
    var failed by remember { mutableStateOf(false) }

    DisposableEffect(placementName) {
        var loaded: NativeAd? = null
        onDispose { loaded?.destroy() }
    }

    GlassCard(modifier = modifier.fillMaxWidth()) {
        val ad = nativeAd
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            AerovantBadge(text = "Sponsored · Test Ad", color = AerovantColors.Warning)
            Text(placementName, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.height(8.dp))
        if (ad != null) {
            Text(ad.headline ?: "Test Native Ad", style = MaterialTheme.typography.titleMedium)
            ad.body?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        } else {
            val ctx = androidx.compose.ui.platform.LocalContext.current
            LaunchedEffect(Unit) {
                AdLoader.Builder(ctx, AdManager.TEST_NATIVE_ID)
                    .forNativeAd { loaded -> nativeAd = loaded }
                    .withAdListener(object : AdListener() {
                        override fun onAdFailedToLoad(err: LoadAdError) { failed = true }
                    })
                    .build()
                    .loadAd(AdRequest.Builder().build())
            }
            Text(
                if (failed) "Test native ad unavailable (offline or restricted network)." else "Loading Google AdMob test native ad…",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
