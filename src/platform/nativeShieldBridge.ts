import { Capacitor, registerPlugin } from '@capacitor/core';

export interface PendingShieldPayload {
  kind: 'url' | 'text' | 'apk' | 'file' | 'none';
  url?: string;
  text?: string;
  fileName?: string;
  permissions?: string[];
}

export interface ShieldStatusNative {
  isNativeAndroid: boolean;
  dnsShieldActive: boolean;
  isDefaultBrowserRole: boolean;
}

interface CheckFirstShieldPlugin {
  getPendingLaunchAction(): Promise<PendingShieldPayload>;
  openUrlInExternalBrowser(options: { url: string }): Promise<{ opened: boolean }>;
  toggleDnsShield(options: { enable: boolean; blockedDomains: string[] }): Promise<{ active: boolean; reason?: string }>;
  getShieldStatus(): Promise<ShieldStatusNative>;
  openLinkHandlerSettings(): Promise<void>;
}

const NativeShield = registerPlugin<CheckFirstShieldPlugin>('CheckFirstShield');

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

export async function toggleAndroidDnsShield(enable: boolean, blockedDomains: string[]): Promise<{ active: boolean; reason?: string }> {
  if (!isNativeAndroidApp()) {
    return { active: false, reason: 'Local DNS VPN Shield runs on the Android APK build.' };
  }
  return NativeShield.toggleDnsShield({ enable, blockedDomains });
}

export async function fetchNativeShieldStatus(): Promise<ShieldStatusNative> {
  if (!isNativeAndroidApp()) {
    return { isNativeAndroid: false, dnsShieldActive: false, isDefaultBrowserRole: false };
  }
  try {
    return await NativeShield.getShieldStatus();
  } catch {
    return { isNativeAndroid: true, dnsShieldActive: false, isDefaultBrowserRole: false };
  }
}

export async function openAndroidLinkHandlerSettings(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  await NativeShield.openLinkHandlerSettings();
}
