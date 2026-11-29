# CheckFirst R8 / ProGuard Keep Rules

-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Preserve CheckFirst native bridge plugins, services, workers & annotations
-keep class app.checkfirst.shield.** { *; }
-keepclassmembers class app.checkfirst.shield.** {
    @com.getcapacitor.PluginMethod public *;
    @com.getcapacitor.annotation.PermissionCallback *;
    @com.getcapacitor.annotation.ActivityCallback *;
    public *;
}

# Preserve Capacitor runtime reflection & JavascriptInterface bridge
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
    @com.getcapacitor.PluginMethod <methods>;
}
-keep class com.getcapacitor.** { *; }
-dontwarn com.getcapacitor.**

# Preserve AndroidX WorkManager workers & foreground/VPN/Tile components
-keep public class * extends androidx.work.Worker
-keep public class * extends androidx.work.ListenableWorker
-keep public class * extends android.net.VpnService
-keep public class * extends android.service.quicksettings.TileService
-keep public class * extends android.service.notification.NotificationListenerService

# ML Kit optional reflection guards
-dontwarn com.google.mlkit.**
-dontwarn com.google.android.gms.**
-dontwarn org.bouncycastle.**
