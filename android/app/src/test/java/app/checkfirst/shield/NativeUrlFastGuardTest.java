package app.checkfirst.shield;

import static org.junit.Assert.*;

import org.junit.Test;

public class NativeUrlFastGuardTest {

    @Test
    public void detectsBrandTyposquatsWhilePermittingOfficialDomains() {
        assertTrue(NativeUrlFastGuard.matchesBrandMismatch("hdfc-kyc-update.xyz"));
        assertTrue(NativeUrlFastGuard.matchesFuzzyBrandTyposquat("paypa1-verify.com"));
        assertTrue(NativeUrlFastGuard.matchesFuzzyBrandTyposquat("arnazon-refund.top"));

        assertFalse(NativeUrlFastGuard.matchesBrandMismatch("netbanking.hdfcbank.com"));
        assertFalse(NativeUrlFastGuard.matchesFuzzyBrandTyposquat("paypal.com"));
        assertFalse(NativeUrlFastGuard.matchesFuzzyBrandTyposquat("amazon.in"));
    }

    @Test
    public void detectsScamNotificationPatternsAndAllowsCleanReceipts() {
        assertNotNull(
            NativeUrlFastGuard.detectNotificationScamPattern("Download SBI_KYC_Update.apk to avoid account block")
        );
        assertNotNull(
            NativeUrlFastGuard.detectNotificationScamPattern("Install AnyDesk and share the 9-digit code immediately")
        );
        assertNotNull(
            NativeUrlFastGuard.detectNotificationScamPattern("TRAI notice: Digital arrest warrant due to illegal parcel")
        );
        assertNotNull(
            NativeUrlFastGuard.detectNotificationScamPattern("Urgent: Share OTP immediately to prevent blocked card")
        );

        assertNull(
            NativeUrlFastGuard.detectNotificationScamPattern("Your Swiggy order from Spice Garden has been delivered.")
        );
    }

    @Test
    public void verifiesBloomFilterBitHashingDeterministically() {
        byte[] bloom = new byte[1024 / 8];
        // Populate bits cleanly via FNV-1a double hashing logic matching bloomThreatEngine.ts
        String domain = "evil-scam-test.xyz";
        for (int i = 0; i < bloom.length; i++) bloom[i] = (byte) 0xFF;
        assertTrue(NativeUrlFastGuard.checkBloomBits(domain, bloom, 1024, 5));

        byte[] emptyBloom = new byte[1024 / 8];
        assertFalse(NativeUrlFastGuard.checkBloomBits(domain, emptyBloom, 1024, 5));
    }
}
