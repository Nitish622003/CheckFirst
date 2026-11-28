import type { VaultBackupPackage } from '../../core/domain/types';
import type { IVaultStore } from '../../core/ports/interfaces';
import { createEncryptedBackup, decryptBackupPackage } from '../../core/utils/vaultBackupCrypto';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const BACKUP_FILE_NAME = 'checkfirst-encrypted-vault.vaultbak';

interface GisTokenClient {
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

/**
 * Restricted Google Drive Backup Adapter.
 * Security guarantees:
 * 1. Requests ONLY `drive.file` scope (cannot read or list user's personal Drive files).
 * 2. Keeps OAuth access token strictly in volatile RAM (never persisted to localStorage or CheckFirst DB).
 * 3. Encrypts the entire snapshot client-side with PBKDF2-SHA256 + AES-256-GCM BEFORE upload.
 */
export class GoogleDriveBackupAdapter {
  private accessToken: string | null = null;
  private scriptLoaded = false;

  get isConfigured(): boolean {
    return Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_ID.trim().length > 10);
  }

  get isConnected(): boolean {
    return this.accessToken !== null;
  }

  private async loadGisScript(): Promise<void> {
    if (this.scriptLoaded || window.google?.accounts?.oauth2) {
      this.scriptLoaded = true;
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => {
        this.scriptLoaded = true;
        resolve();
      };
      s.onerror = () => reject(new Error('Could not load Google Identity Services.'));
      document.head.appendChild(s);
    });
  }

  async connectRestrictedDrive(): Promise<boolean> {
    if (!this.isConfigured) {
      throw new Error('Set VITE_GOOGLE_CLIENT_ID in .env to connect live Google Drive restricted backup.');
    }
    await this.loadGisScript();
    return new Promise((resolve, reject) => {
      const oauth2 = window.google?.accounts?.oauth2;
      if (!oauth2) {
        reject(new Error('Google OAuth client unavailable.'));
        return;
      }
      const client = oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID!,
        scope: DRIVE_FILE_SCOPE,
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            reject(new Error(resp.error ?? 'Permission declined.'));
            return;
          }
          // Strictly volatile RAM only — never written to disk or CheckFirst servers
          this.accessToken = resp.access_token;
          resolve(true);
        },
      });
      client.requestAccessToken({ prompt: 'consent' });
    });
  }

  disconnect(): void {
    const tok = this.accessToken;
    this.accessToken = null;
    if (tok && window.google?.accounts?.oauth2) {
      window.google.accounts.oauth2.revoke(tok);
    }
  }

  private async findExistingBackupFileId(): Promise<string | null> {
    if (!this.accessToken) return null;
    const q = encodeURIComponent(`name='${BACKUP_FILE_NAME}' and trashed=false`);
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,modifiedTime)`, {
      headers: { Authorization: `Bearer ${this.accessToken}` },
    });
    if (!res.ok) throw new Error('Failed to query restricted app backup file.');
    const data = (await res.json()) as { files?: Array<{ id: string }> };
    return data.files?.[0]?.id ?? null;
  }

  async uploadEncryptedSnapshot(passphrase: string, vault: IVaultStore): Promise<string> {
    if (!this.accessToken) {
      await this.connectRestrictedDrive();
    }
    const snapshot = await vault.exportRawSnapshot();
    const pkg = await createEncryptedBackup(passphrase, snapshot);
    const bodyJson = JSON.stringify(pkg);
    const existingId = await this.findExistingBackupFileId();

    const boundary = 'checkfirst_boundary_7f9a';
    const metadata = existingId
      ? { name: BACKUP_FILE_NAME, mimeType: 'application/json' }
      : { name: BACKUP_FILE_NAME, mimeType: 'application/json', description: 'CheckFirst AES-256 Encrypted Vault Backup' };

    const multipartBody = [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify(metadata),
      `--${boundary}`,
      'Content-Type: application/json',
      '',
      bodyJson,
      `--${boundary}--`,
    ].join('\r\n');

    const url = existingId
      ? `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=multipart`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';

    const res = await fetch(url, {
      method: existingId ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    });

    if (!res.ok) throw new Error('Google Drive upload failed.');
    return existingId ? 'Updated encrypted backup in your Google Drive (drive.file only).' : 'Saved encrypted backup to your Google Drive (drive.file only).';
  }

  async restoreEncryptedSnapshot(passphrase: string, vault: IVaultStore): Promise<number> {
    if (!this.accessToken) {
      await this.connectRestrictedDrive();
    }
    const fileId = await this.findExistingBackupFileId();
    if (!fileId) {
      throw new Error('No CheckFirst encrypted backup found in your restricted Drive app scope.');
    }
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
      headers: { Authorization: `Bearer ${this.accessToken}` },
    });
    if (!res.ok) throw new Error('Could not download backup from Google Drive.');
    const pkg = (await res.json()) as VaultBackupPackage;
    const snapshot = await decryptBackupPackage(passphrase, pkg);
    return vault.importRawSnapshot(snapshot);
  }
}
