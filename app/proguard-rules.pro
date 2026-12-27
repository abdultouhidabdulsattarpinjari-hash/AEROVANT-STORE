# Keep Retrofit DTOs and Gson models
-keepattributes Signature, *Annotation*
-keep class com.aerovant.store.core.network.** { *; }
-keep class com.aerovant.store.domain.entities.** { *; }
-dontwarn okhttp3.**
