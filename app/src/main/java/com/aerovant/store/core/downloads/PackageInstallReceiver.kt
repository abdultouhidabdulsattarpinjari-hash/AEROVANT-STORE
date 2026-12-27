package com.aerovant.store.core.downloads

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Receives real OS-level confirmation when Android finishes installing or replacing a package.
 * Ensures the app never reports fake installation success.
 */
class PackageInstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val pkg = intent.data?.schemeSpecificPart ?: return
        when (intent.action) {
            Intent.ACTION_PACKAGE_ADDED, Intent.ACTION_PACKAGE_REPLACED -> {
                _lastInstalledEvent.value = "${intent.action}:$pkg:${System.currentTimeMillis()}"
            }
        }
    }

    companion object {
        private val _lastInstalledEvent = MutableStateFlow<String?>(null)
        val lastInstalledEvent: StateFlow<String?> = _lastInstalledEvent.asStateFlow()
    }
}
