import type { Capabilities } from '../../core/domain/types';
import type { IEntitlementProvider } from '../../core/ports/interfaces';

export class FreeEntitlementsAdapter implements IEntitlementProvider {
  getCapabilities(): Capabilities {
    return {
      tier: 'free',
      cloudSync: true,
      multiChannelAlerts: false,
      enhancedOcr: true,
      allLuxuryThemes: true,
    } as unknown as Capabilities;
  }
}
