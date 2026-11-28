import type { Capabilities } from '../../core/domain/types';
import type { IEntitlementProvider } from '../../core/ports/interfaces';

export class FreeEntitlementsAdapter implements IEntitlementProvider {
  getCapabilities(): Capabilities {
    return {
      tier: 'free',
      cloudSync: false,
      multiChannelAlerts: false,
      enhancedOcr: false,
      allLuxuryThemes: true,
    };
  }
}
