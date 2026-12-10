-dontwarn com.google.errorprone.annotations.**
-dontwarn javax.annotation.**
-dontwarn org.bouncycastle.**

# Entry points declared in AndroidManifest.xml and androidx.startup / WorkManager
-keep public class app.checkfirst.shield.MainActivity
-keep public class app.checkfirst.shield.native.LinkGatekeeperActivity
-keep public class app.checkfirst.shield.native.CheckFirstNotificationListenerService
-keep public class app.checkfirst.shield.native.LocalDnsShieldVpnService
-keep public class app.checkfirst.shield.native.CheckFirstDnsTileService
-keep public class app.checkfirst.shield.native.ScreenshotWatcherWorker { public <init>(...); }
-keep public class app.checkfirst.shield.native.ThreatFeedSyncWorker { public <init>(...); }
-keep public class app.checkfirst.shield.ui.state.CheckFirstViewModel { public <init>(...); }

# Respect @Keep annotations across native/core helpers
-keepclasseswithmembers class * {
    @androidx.annotation.Keep <methods>;
}
-keep @androidx.annotation.Keep class * { *; }
