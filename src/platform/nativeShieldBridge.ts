import { Capacitor, registerPlugin } from '@capacitor/core';

export interface PendingShieldPayload {
  kind: 'url' | 'text' | 'apk' | 'file' | 'shortcut' | 'none';
  url?: string;
  text?: string;
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
  permissions?: string[];
  packageName?: string;
  signerSha256?: string;
  hasEmbeddedApk?: boolean;
  zipBombFlag?: boolean;
  shortcutTab?: 'check' | 'radar' | 'vault' | 'shield';
  shortcutTool?: 'qr' | 'paste';
}

export interface AutoCapturedNativeItem {
  kind: 'scam_alert' | 'screenshot_ocr';
  title: string;
  text: string;
  sourceTag: string;
  riskReason?: string;
  capturedAtMs: number;
}

export interface ShieldStatusNative {
  isNativeAndroid: boolean;
  dnsShieldActive: boolean;
  isDefaultBrowserRole: boolean;
  silentPassEnabled: boolean;
  notifScannerEnabled: boolean;
  notificationAccessGranted: boolean;
  screenshotWatcherEnabled: boolean;
  mediaPermissionGranted: boolean;
  feedSyncEnabled: boolean;
  flagSecureEnabled: boolean;
  feedUrl?: string;
}

export interface NativeAutomationConfig {
  silentPassEnabled?: boolean;
  notifScannerEnabled?: boolean;
  screenshotWatcherEnabled?: boolean;
  feedSyncEnabled?: boolean;
  flagSecureEnabled?: boolean;
  feedUrl?: string;
  blockedDomains?: string[];
}

interface CheckFirstShieldPlugin {
  getPendingLaunchAction(): Promise<PendingShieldPayload>;
  openUrlInExternalBrowser(options: { url: string }): Promise<{ opened: boolean }>;
  toggleDnsShield(options: { enable: boolean; blockedDomains: string[] }): Promise<{ active: boolean; reason?: string }>;
  getShieldStatus(): Promise<ShieldStatusNative>;
  setAutomationConfig(options: NativeAutomationConfig): Promise<ShieldStatusNative>;
  consumeAutoCapturedItems(): Promise<{ items: AutoCapturedNativeItem[] }>;
  triggerScreenshotSweepNow(): Promise<{ queued: boolean; granted?: boolean }>;
  authenticateDeviceLock(options?: { reason?: string }): Promise<{ authenticated: boolean; reason?: string }>;
  openLinkHandlerSettings(): Promise<void>;
  openNotificationListenerSettings(): Promise<void>;
  setSystemBarTheme(options: { bgHex: string; isDark: boolean }): Promise<void>;
  setCanGoBack(options: { canGoBack: boolean }): Promise<void>;
  performHaptic(options: { style?: 'light' | 'medium' | 'heavy' }): Promise<void>;
  requestCameraPermission(): Promise<{ granted: boolean }>;
  exportAndShareFile(options: {
    filename: string;
    content: string;
    mimeType: string;
    shareTitle?: string;
  }): Promise<{ shared: boolean; filename?: string }>;
  addListener(
    eventName: 'shieldIntentReceived',
    listenerFunc: (payload: PendingShieldPayload) => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'androidBackPressed',
    listenerFunc: () => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const NativeShield = registerPlugin<CheckFirstShieldPlugin>('CheckFirstShield');

const DEFAULT_STATUS: ShieldStatusNative = {
  isNativeAndroid: false,
  dnsShieldActive: false,
  isDefaultBrowserRole: false,
  silentPassEnabled: true,
  notifScannerEnabled: false,
  notificationAccessGranted: false,
  screenshotWatcherEnabled: false,
  mediaPermissionGranted: false,
  feedSyncEnabled: true,
  flagSecureEnabled: true,
};

export function isNativeAndroidApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function consumePendingShieldIntent(): Promise<PendingShieldPayload> {
  if (!isNativeAndroidApp()) return { kind: 'none' };
  try {
    return await NativeShield.getPendingLaunchAction();
  } catch {
    return { kind: 'none' };
  }
}

export async function addShieldIntentListener(
  cb: (payload: PendingShieldPayload) => void
): Promise<() => void> {
  if (!isNativeAndroidApp()) return () => {};
  try {
    const handle = await NativeShield.addListener('shieldIntentReceived', cb);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function forwardSafeLinkToBrowser(url: string): Promise<boolean> {
  if (!isNativeAndroidApp()) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  }
  try {
    const res = await NativeShield.openUrlInExternalBrowser({ url });
    return res.opened;
  } catch {
    return false;
  }
}

const WEB_SHIELD_PREFS_KEY = 'checkfirst_web_shield_prefs_v1';

function readWebShieldStatus(): ShieldStatusNative {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(WEB_SHIELD_PREFS_KEY) : null;
    if (!raw) return DEFAULT_STATUS;
    const parsed = JSON.parse(raw) as Partial<ShieldStatusNative>;
    return { ...DEFAULT_STATUS, ...parsed, isNativeAndroid: false };
  } catch {
    return DEFAULT_STATUS;
  }
}

function writeWebShieldStatus(patch: Partial<ShieldStatusNative>): ShieldStatusNative {
  const next = { ...readWebShieldStatus(), ...patch, isNativeAndroid: false };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WEB_SHIELD_PREFS_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export async function toggleAndroidDnsShield(
  enable: boolean,
  blockedDomains: string[]
): Promise<{ active: boolean; reason?: string }> {
  if (!isNativeAndroidApp()) {
    const next = writeWebShieldStatus({ dnsShieldActive: enable });
    return {
      active: next.dnsShieldActive,
      reason: next.dnsShieldActive ? 'Web Link Filter On (APK needed for OS VPN)' : 'DNS Shield Off',
    };
  }
  return NativeShield.toggleDnsShield({ enable, blockedDomains });
}

export async function fetchNativeShieldStatus(): Promise<ShieldStatusNative> {
  if (!isNativeAndroidApp()) return readWebShieldStatus();
  try {
    return await NativeShield.getShieldStatus();
  } catch {
    return { ...DEFAULT_STATUS, isNativeAndroid: true };
  }
}

export async function configureNativeAutomation(config: NativeAutomationConfig): Promise<ShieldStatusNative> {
  if (!isNativeAndroidApp()) {
    const patch: Partial<ShieldStatusNative> = {};
    if (typeof config.silentPassEnabled === 'boolean') patch.silentPassEnabled = config.silentPassEnabled;
    if (typeof config.notifScannerEnabled === 'boolean') patch.notifScannerEnabled = config.notifScannerEnabled;
    if (typeof config.screenshotWatcherEnabled === 'boolean') patch.screenshotWatcherEnabled = config.screenshotWatcherEnabled;
    if (typeof config.feedSyncEnabled === 'boolean') patch.feedSyncEnabled = config.feedSyncEnabled;
    if (typeof config.flagSecureEnabled === 'boolean') patch.flagSecureEnabled = config.flagSecureEnabled;
    if (typeof config.feedUrl === 'string') patch.feedUrl = config.feedUrl;
    return writeWebShieldStatus(patch);
  }
  try {
    return await NativeShield.setAutomationConfig(config);
  } catch {
    return { ...DEFAULT_STATUS, isNativeAndroid: true };
  }
}

export async function consumeNativeAutoCapturedItems(): Promise<AutoCapturedNativeItem[]> {
  if (!isNativeAndroidApp()) return [];
  try {
    const res = await NativeShield.consumeAutoCapturedItems();
    return Array.isArray(res?.items) ? res.items : [];
  } catch {
    return [];
  }
}

export async function triggerNativeScreenshotSweep(): Promise<{ queued: boolean; granted?: boolean }> {
  if (!isNativeAndroidApp()) {
    return { queued: false, granted: false };
  }
  try {
    return await NativeShield.triggerScreenshotSweepNow();
  } catch {
    return { queued: false, granted: false };
  }
}

export async function openAndroidLinkHandlerSettings(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  await NativeShield.openLinkHandlerSettings();
}

export async function openAndroidNotificationListenerSettings(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  await NativeShield.openNotificationListenerSettings();
}

export async function authenticateDeviceLock(
  reason = 'Unlock your CheckFirst private vault'
): Promise<{ authenticated: boolean; reason?: string }> {
  if (!isNativeAndroidApp()) {
    return { authenticated: false, reason: 'Device screen lock unlock requires the Android APK build.' };
  }
  try {
    return await NativeShield.authenticateDeviceLock({ reason });
  } catch {
    return { authenticated: false, reason: 'Device unlock unavailable or cancelled.' };
  }
}

export async function syncNativeSystemBars(bgHex: string, isDark: boolean): Promise<void> {
  if (!isNativeAndroidApp()) return;
  try {
    await NativeShield.setSystemBarTheme({ bgHex, isDark });
  } catch {
    // Ignore on non-Android web runtimes
  }
}

export async function setNativeCanGoBack(canGoBack: boolean): Promise<void> {
  if (!isNativeAndroidApp()) return;
  try {
    await NativeShield.setCanGoBack({ canGoBack });
  } catch {
    // Ignore
  }
}

export async function ensureNativeCameraPermission(): Promise<boolean> {
  if (!isNativeAndroidApp()) return true;
  try {
    const res = await NativeShield.requestCameraPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

/**
 * Exports or shares generated text documents (.html Claim Bundles, .vaultbak backups, .ics alerts).
 * Uses Android FileProvider + Share Sheet inside Capacitor APK so WebView never drops blob downloads.
 */
export async function exportOrShareTextFile(options: {
  filename: string;
  content: string;
  mimeType: string;
  shareTitle?: string;
}): Promise<'shared' | 'downloaded'> {
  if (isNativeAndroidApp()) {
    try {
      const res = await NativeShield.exportAndShareFile(options);
      if (res?.shared) return 'shared';
    } catch {
      // Fallback to browser anchor download below
    }
  }
  const blob = new Blob([options.content], { type: `${options.mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = options.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return 'downloaded';
}

export async function addAndroidBackListener(cb: () => void): Promise<() => void> {
  if (!isNativeAndroidApp()) return () => {};
  try {
    const handle = await NativeShield.addListener('androidBackPressed', cb);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export function triggerHaptic(durationMs = 8): void {
  if (isNativeAndroidApp()) {
    const style = durationMs >= 14 ? 'heavy' : durationMs >= 9 ? 'medium' : 'light';
    void NativeShield.performHaptic({ style }).catch(() => {});
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(durationMs);
    } catch {
      // Ignore blocked vibration contexts
    }
  }
}

export function parseAutoIngestFromUrlHash(): { title?: string; text: string; sourceTag?: string } | null {
  try {
    const hash = window.location.hash || '';
    if (!hash.startsWith('#auto-ingest=')) return null;
    const raw = decodeURIComponent(hash.slice('#auto-ingest='.length));
    const parsed = JSON.parse(raw) as { title?: string; text?: string; sourceTag?: string };
    if (!parsed?.text || !parsed.text.trim()) return null;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    return { title: parsed.title, text: parsed.text.trim(), sourceTag: parsed.sourceTag };
  } catch {
    return null;
  }
}
