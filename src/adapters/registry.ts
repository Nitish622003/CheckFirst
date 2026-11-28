import { DeterministicAnalyzer } from '../core/engines/unifiedAnalyzer';
import type { AppServices } from '../core/ports/interfaces';
import { HybridAuthAdapter } from './auth/hybridAuthAdapter';
import { GmailAutoSyncAdapter } from './cloud/gmailAutoSyncAdapter';
import { GoogleDriveBackupAdapter } from './cloud/googleDriveBackupAdapter';
import { LocalNotifierAdapter } from './free/localNotifierAdapter';
import { LocalOcrAdapter } from './free/localOcrAdapter';
import { LocalVaultAdapter } from './free/localVaultAdapter';
import { NeuralClientAdapter } from './free/neuralClientAdapter';
import { SupabaseSyncAdapter } from './sync/supabaseSyncAdapter';

export function createAppServices(): AppServices {
  return {
    ocr: new LocalOcrAdapter(),
    neural: new NeuralClientAdapter(),
    analyzer: new DeterministicAnalyzer(),
    vault: new LocalVaultAdapter(),
    auth: new HybridAuthAdapter(),
    sync: new SupabaseSyncAdapter(),
    driveBackup: new GoogleDriveBackupAdapter(),
    gmailSync: new GmailAutoSyncAdapter(),
    notifier: new LocalNotifierAdapter(),
    entitlements: {
      getCapabilities: () => ({
        tier: 'free',
        cloudSync: true,
        multiChannelAlerts: false,
        enhancedOcr: true,
        neuralEngine: true,
      }),
    },
  };
}
