import { DeterministicAnalyzer } from '../core/engines/unifiedAnalyzer';
import type { AppServices } from '../core/ports/interfaces';
import { FreeEntitlementsAdapter } from './free/freeEntitlementsAdapter';
import { LocalNotifierAdapter } from './free/localNotifierAdapter';
import { LocalOcrAdapter } from './free/localOcrAdapter';
import { LocalVaultAdapter } from './free/localVaultAdapter';

/**
 * Central Ports & Adapters Service Registry.
 * Free v1 adapters are wired by default ($0 runtime).
 * Future Pro/Cloud adapters swap in cleanly here with zero UI changes.
 */
export function createAppServices(): AppServices {
  return {
    ocr: new LocalOcrAdapter(),
    analyzer: new DeterministicAnalyzer(),
    vault: new LocalVaultAdapter(),
    notifier: new LocalNotifierAdapter(),
    entitlements: new FreeEntitlementsAdapter(),
  };
}
