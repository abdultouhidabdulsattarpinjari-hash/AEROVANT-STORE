package com.aerovant.store

import com.aerovant.store.core.common.Formatters
import org.junit.Assert.assertEquals
import org.junit.Test

class FormattersTest {
    @Test
    fun formatBytes_scalesUnitsCorrectly() {
        assertEquals("512 B", Formatters.formatBytes(512))
        assertEquals("1.0 KB", Formatters.formatBytes(1024))
        assertEquals("2.00 MB", Formatters.formatBytes(2L * 1024 * 1024))
    }

    @Test
    fun formatCount_compactsThousandsAndMillions() {
        assertEquals("999", Formatters.formatCount(999))
        assertEquals("1.5K", Formatters.formatCount(1500))
        assertEquals("2.5M", Formatters.formatCount(2_500_000))
    }
}
