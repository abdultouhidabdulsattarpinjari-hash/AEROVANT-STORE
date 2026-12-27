package com.aerovant.store.core.network

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.aerovant.store.BuildConfig
import com.aerovant.store.core.designsystem.ThemeMode

class TokenManager(context: Context) {
    private val prefs: SharedPreferences = run {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context,
            "aerovant_secure_prefs",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    var accessToken: String?
        get() = prefs.getString("access_token", null)
        set(value) = prefs.edit().putString("access_token", value).apply()

    var apiBaseUrl: String
        get() {
            val saved = prefs.getString("api_base_url", null)?.trim()
            val raw = if (!saved.isNullOrBlank()) saved else BuildConfig.API_BASE_URL
            return if (raw.endsWith("/")) raw else "$raw/"
        }
        set(value) {
            val normalized = value.trim().let { if (it.endsWith("/")) it else "$it/" }
            prefs.edit().putString("api_base_url", normalized).apply()
        }

    var onboardingComplete: Boolean
        get() = prefs.getBoolean("onboarding_complete", false)
        set(value) = prefs.edit().putBoolean("onboarding_complete", value).apply()

    var themeMode: ThemeMode
        get() = when (prefs.getString("theme_mode", "DARK")) {
            "LIGHT" -> ThemeMode.LIGHT
            "SYSTEM" -> ThemeMode.SYSTEM
            else -> ThemeMode.DARK
        }
        set(value) = prefs.edit().putString("theme_mode", value.name).apply()

    fun clearSession() {
        prefs.edit().remove("access_token").apply()
    }
}
