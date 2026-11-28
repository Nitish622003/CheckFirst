/**
 * Shared Google Identity Services (GIS) OAuth2 browser token helper.
 * Used by both Restricted Google Drive Backup (`drive.file`) and
 * On-Device Gmail Purchases Auto-Sync (`gmail.readonly`).
 * Tokens remain strictly in volatile RAM and are never stored on servers.
 */

export interface GisTokenClient {
  requestAccessToken: (opts?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: { access_token?: string; error?: string }) => void;
          }) => GisTokenClient;
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

export function getGoogleClientId(): string | undefined {
  const id = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
  return id && id.trim().length > 10 ? id.trim() : undefined;
}

let gisLoadPromise: Promise<void> | null = null;

export async function loadGisOAuth2(): Promise<void> {
  if (window.google?.accounts?.oauth2) return;
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Could not load Google Identity Services.'));
    };
    document.head.appendChild(s);
  });

  return gisLoadPromise;
}

export async function requestGoogleAccessToken(scope: string, prompt: '' | 'consent' = 'consent'): Promise<string> {
  const clientId = getGoogleClientId();
  if (!clientId) {
    throw new Error('Set VITE_GOOGLE_CLIENT_ID in .env to enable Google OAuth connection.');
  }
  await loadGisOAuth2();
  return new Promise<string>((resolve, reject) => {
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
      reject(new Error('Google OAuth client unavailable.'));
      return;
    }
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error ?? 'Google permission declined.'));
          return;
        }
        resolve(resp.access_token);
      },
    });
    client.requestAccessToken({ prompt });
  });
}

export function revokeGoogleAccessToken(token: string | null): void {
  if (token && window.google?.accounts?.oauth2) {
    window.google.accounts.oauth2.revoke(token);
  }
}
