import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { LocalVaultAdapter } from '../../adapters/free/localVaultAdapter';
import { createAppServices } from '../../adapters/registry';
import { analyzeScamMessage } from '../../core/engines/scamEngine';
import { ThemePopover } from '../components/ThemePopover';
import { ProfilePopover } from '../components/ProfilePopover';
import { ToastBanner } from '../components/ToastBanner';
import { UpiPaymentCard } from '../components/UpiPaymentCard';
import { StructuredText } from '../components/StructuredText';
import { DocumentEditForm } from '../components/DocumentEditForm';
import { DeadlineEditForm } from '../components/DeadlineEditForm';
import { PrivacyLockOverlay } from '../components/PrivacyLockOverlay';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { SkeletonCards } from '../components/SkeletonLoader';
import { BlocklistModal } from '../components/BlocklistModal';
import { hasCompletedOnboarding, OnboardingModal } from '../components/OnboardingModal';
import { hasOpenPortal, Portal, tryCloseTopPortal } from '../components/Portal';
import { parsePwaLaunchIntent } from '../../App';
import { CheckTab } from '../tabs/CheckTab';
import { GuardTab } from '../tabs/GuardTab';
import { RadarTab } from '../tabs/RadarTab';
import { VaultTab } from '../tabs/VaultTab';
import { ProfileTab } from '../tabs/ProfileTab';
import { MobileCheckScreen } from '../mobile/MobileCheckScreen';
import { MobileRadarScreen } from '../mobile/MobileRadarScreen';
import { MobileVaultScreen } from '../mobile/MobileVaultScreen';

describe('CheckFirst UI Components & Responsive Views Smoke Suite', () => {
  const services = createAppServices();
  const noopAsync = async () => {};
  const noop = () => {};

  const sampleDoc = {
    id: 'doc-1',
    schemaVersion: 2 as const,
    docType: 'message' as const,
    title: 'URGENT: Your HDFC Bank account will be blocked i',
    merchant: 'HDFC',
    rawText: 'URGENT: Your HDFC Bank account will be blocked in 2 hrs. Update KYC.',
    pinned: true,
    amountMinor: 500000,
    currency: 'INR',
    docDateUtc: '2026-11-24T06:10:00.000Z',
    createdAtUtc: '2026-11-24T06:10:00.000Z',
    updatedAtUtc: '2026-11-24T06:10:00.000Z',
  };

  const sampleDeadline = {
    id: 'dl-1',
    schemaVersion: 2 as const,
    deadlineType: 'trial' as const,
    title: 'Adobe Creative Cloud Trial',
    merchant: 'Adobe',
    amountMinor: 167500,
    currency: 'INR',
    billingCycle: 'monthly' as const,
    dueAtUtc: '2026-12-10T09:00:00.000Z',
    remindOffsetsSec: [-172800],
    status: 'active' as const,
    createdAtUtc: '2026-12-01T00:00:00.000Z',
    updatedAtUtc: '2026-12-01T00:00:00.000Z',
  };

  it('renders ThemePopover with Theme, Aurora Glass Dark, Daylight Clean & Dark Graphite', () => {
    const html = renderToStaticMarkup(
      <ThemePopover open={true} activeTheme="aurora-velvet" onSelectTheme={noopAsync} onClose={noop} />
    );
    expect(html).toContain('>Theme<');
    expect(html).toContain('Aurora Glass Dark');
    expect(html).toContain('Daylight Clean');
    expect(html).toContain('Dark Graphite');

    const profileSheetHtml = renderToStaticMarkup(
      <ProfilePopover open={true} user={null} onClose={noop} onOpenThemes={noop} onOpenSettings={noop} />
    );
    expect(profileSheetHtml).toContain('Appearance &amp; Theme');
    expect(profileSheetHtml).toContain('Settings');
  });

  it('renders ToastBanner with dark frosted container & dismiss action', () => {
    const html = renderToStaticMarkup(
      <ToastBanner
        toast={{ msg: 'Theme · Aurora Glass Dark', undo: vi.fn(noopAsync) }}
        activeTheme="aurora-velvet"
        onDismiss={noop}
      />
    );
    expect(html).toContain('Theme · Aurora Glass Dark');
    expect(html).toContain('Undo');
    expect(html).toContain('Dismiss notification');
  });

  it('renders UpiPaymentCard, StructuredText & Edit Forms cleanly', () => {
    const rep = analyzeScamMessage('upi://collect?pa=refund@ybl&pn=Helpdesk&am=1500&mode=02');
    const upiHtml = renderToStaticMarkup(<UpiPaymentCard upi={rep.upiSummary!} />);
    expect(upiHtml).toContain('UPI Collect / Auto-Debit Trap');
    expect(upiHtml).toContain('refund@ybl');
    expect(upiHtml).toContain('Debits account');

    const textHtml = renderToStaticMarkup(<StructuredText text="Signal: Phishing domain; Action: Ignore link" />);
    expect(textHtml).toContain('<ul');
    expect(textHtml).toContain('Signal:');

    const docFormHtml = renderToStaticMarkup(
      <DocumentEditForm doc={sampleDoc} onSave={noopAsync} onCancel={noop} />
    );
    expect(docFormHtml).toContain('Edit Document Details');

    const dlFormHtml = renderToStaticMarkup(
      <DeadlineEditForm deadline={sampleDeadline} onSave={noopAsync} onCancel={noop} />
    );
    expect(dlFormHtml).toContain('Edit Reminder Details');
  });

  it('renders Check, Radar, Guard, Vault & Profile desktop + mobile screens cleanly', async () => {
    const vault = new LocalVaultAdapter();
    await vault.init();
    const docs = [sampleDoc, ...(await vault.listDocuments())];
    const deadlines = [sampleDeadline, ...(await vault.listDeadlines())];
    const history = await vault.listCheckHistory();

    const neuralReady = {
      state: 'ready' as const,
      progressPct: 100,
      detail: 'On-device AI active',
      modelName: 'Xenova/all-MiniLM-L6-v2',
    };

    const guardHtml = renderToStaticMarkup(
      <GuardTab
        threatFeedInfo={{ loaded: true, domains: 302, verified: true }}
        neuralStatus={neuralReady}
        autoFileEnabled={true}
        onToggleAutoFile={noop}
        onScanScreenshotsNow={noopAsync}
        onApkSelected={noopAsync}
        onRefreshThreatFeed={noopAsync}
        onOpenPermissions={noop}
        onToast={noop}
      />
    );
    expect(guardHtml).toContain('DNS Shield');
    expect(guardHtml).toContain('Protection Setup');
    expect(guardHtml).toContain('APK Safety Inspector');

    const mobileVaultHtml = renderToStaticMarkup(
      <MobileVaultScreen
        services={services}
        neuralStatus={neuralReady}
        documents={docs}
        deadlines={deadlines}
        checkHistory={history}
        query=""
        filterType="all"
        pinnedOnly={false}
        autoFileEnabled={true}
        onToggleAutoFile={noop}
        onGmailAutoSync={noopAsync}
        onDisconnectGmail={noop}
        onScanScreenshotsNow={noopAsync}
        onQueryChange={noop}
        onFilterChange={noop}
        onPinnedOnlyChange={noop}
        onRefresh={noopAsync}
        onClearDocuments={noopAsync}
        onClearHistory={noopAsync}
        onSendToCheck={noop}
        onToast={noop}
      />
    );
    // Verifies word-boundary repair on "blocked i" + clean date + Pinned pill
    expect(mobileVaultHtml).toContain('blocked in 2…');
    expect(mobileVaultHtml).toContain('24 Nov 2026');
    expect(mobileVaultHtml).toContain('Pinned');

    const desktopVaultHtml = renderToStaticMarkup(
      <VaultTab
        services={services}
        neuralStatus={neuralReady}
        documents={docs}
        deadlines={deadlines}
        checkHistory={history}
        query=""
        filterType="all"
        pinnedOnly={false}
        autoFileEnabled={true}
        onToggleAutoFile={noop}
        onGmailAutoSync={noopAsync}
        onDisconnectGmail={noop}
        onScanScreenshotsNow={noopAsync}
        onQueryChange={noop}
        onFilterChange={noop}
        onPinnedOnlyChange={noop}
        onRefresh={noopAsync}
        onClearDocuments={noopAsync}
        onClearHistory={noopAsync}
        onSendToCheck={noop}
        onToast={noop}
      />
    );
    expect(desktopVaultHtml).toContain('Memory Vault');

    const radarHtml = renderToStaticMarkup(
      <RadarTab
        services={services}
        deadlines={deadlines}
        onRefresh={noopAsync}
        onClearDeadlines={noopAsync}
        onToast={noop}
      />
    );
    expect(radarHtml).toContain('Due Within 4 Days');
    expect(radarHtml).toContain('Trials &amp; Subs');

    const mobileRadarHtml = renderToStaticMarkup(
      <MobileRadarScreen
        services={services}
        deadlines={deadlines}
        onRefresh={noopAsync}
        onClearDeadlines={noopAsync}
        onToast={noop}
      />
    );
    expect(mobileRadarHtml).toContain('10 Dec 2026');
    expect(mobileRadarHtml).toContain('Add deadline reminder');

    const checkHtml = renderToStaticMarkup(
      <CheckTab
        services={services}
        neuralStatus={neuralReady}
        checkHistory={history}
        documents={docs}
        deadlines={deadlines}
        autoFileEnabled={true}
        onOpenShield={noop}
        onSavedToVault={noopAsync}
        onSavedToRadar={noopAsync}
        onHistoryAdded={noopAsync}
        onClearHistory={noopAsync}
        onToast={noop}
      />
    );
    expect(checkHtml).toContain('Verify any link, bill, or contract');
    expect(checkHtml).toContain('Voice dictation');

    const mobileCheckHtml = renderToStaticMarkup(
      <MobileCheckScreen
        services={services}
        neuralStatus={neuralReady}
        checkHistory={history}
        documents={docs}
        deadlines={deadlines}
        autoFileEnabled={true}
        pane="input"
        onPaneChange={noop}
        onSavedToVault={noopAsync}
        onSavedToRadar={noopAsync}
        onHistoryAdded={noopAsync}
        onClearHistory={noopAsync}
        onToast={noop}
      />
    );
    expect(mobileCheckHtml).toContain('Check before you act');
    expect(mobileCheckHtml).toContain('Open QR scanner');

    for (const section of ['overview', 'library', 'history', 'permissions', 'settings'] as const) {
      const profHtml = renderToStaticMarkup(
        <ProfileTab
          section={section}
          onSectionChange={noop}
          onBackFromProfile={noop}
          services={services}
          user={null}
          syncStatus={{ mode: 'local-only', lastSyncedUtc: null, pendingCount: 0, state: 'idle' }}
          neuralStatus={neuralReady}
          activeTheme="aurora-velvet"
          pinEnabled={true}
          biometricEnabled={true}
          hasSyncPassphrase={false}
          autoFileEnabled={true}
          documents={docs}
          checkHistory={history}
          query=""
          onToggleAutoFile={noop}
          onGmailAutoSync={noopAsync}
          onDisconnectGmail={noop}
          onScanScreenshotsNow={noopAsync}
          onQueryChange={noop}
          onRefresh={noopAsync}
          onClearHistory={noopAsync}
          onSendToCheck={noop}
          onOpenGuard={noop}
          onOpenVault={noop}
          onSelectTheme={noopAsync}
          onRestored={noopAsync}
          onSyncNow={noopAsync}
          onSetPin={noopAsync}
          onToggleBiometric={noopAsync}
          onSetSyncPassphrase={noopAsync}
          onToast={noop}
        />
      );
      expect(profHtml.length).toBeGreaterThan(200);
    }

    const lockHtml = renderToStaticMarkup(
      <PrivacyLockOverlay locked={true} pinHash="pbkdf2_v2:test" biometricEnabled={true} onUnlock={noop} />
    );
    expect(lockHtml).toContain('CheckFirst Vault Locked');
  });

  it('renders ErrorBoundary pass-through, fallback alert card, and Portal SSR safety', () => {
    const okHtml = renderToStaticMarkup(
      <ErrorBoundary scope="Check screen">
        <div>Healthy view</div>
      </ErrorBoundary>
    );
    expect(okHtml).toContain('Healthy view');

    const derived = ErrorBoundary.getDerivedStateFromError(new Error('ChunkLoadError: 404'));
    expect(derived).toEqual({ hasError: true, message: 'ChunkLoadError: 404' });

    const crashed = new ErrorBoundary({ scope: 'Vault', children: null });
    crashed.state = derived;
    const alertHtml = renderToStaticMarkup(crashed.render() as ReactElement);
    expect(alertHtml).toContain('Vault couldn’t load');
    expect(alertHtml).toContain('Retry View');
    expect(alertHtml).toContain('ChunkLoadError: 404');

    expect(hasOpenPortal()).toBe(false);
    expect(tryCloseTopPortal()).toBe(false);
    const portalHtml = renderToStaticMarkup(
      <Portal onClose={noop}>
        <div>Dialog</div>
      </Portal>
    );
    expect(portalHtml).toBe('');

    const updateToastHtml = renderToStaticMarkup(
      <ToastBanner
        toast={{ msg: 'App update ready offline', undo: vi.fn(noopAsync), actionLabel: 'Reload' }}
        activeTheme="dark-graphite"
        onDismiss={noop}
      />
    );
    expect(updateToastHtml).toContain('App update ready offline');
    expect(updateToastHtml).toContain('Reload');

    const guardRulesHtml = renderToStaticMarkup(
      <GuardTab
        threatFeedInfo={{ loaded: true, domains: 302, verified: true }}
        neuralStatus={{ state: 'ready', progressPct: 100, detail: 'Active', modelName: 'MiniLM' }}
        autoFileEnabled={true}
        onToggleAutoFile={noop}
        onScanScreenshotsNow={noopAsync}
        onApkSelected={noopAsync}
        onRefreshThreatFeed={noopAsync}
        onOpenPermissions={noop}
        onToast={noop}
      />
    );
    expect(guardRulesHtml).toContain('My Allow &amp; Block Rules');
    expect(guardRulesHtml).toContain('Manage Guard Blocklist');
    expect(guardRulesHtml).toContain('View All');
    expect(
      renderToStaticMarkup(
        <BlocklistModal
          open={false}
          onClose={noop}
          threatFeedInfo={{ loaded: false, domains: 12, verified: false }}
          trustLists={{ allowlist: [], blocklist: [] }}
          ruleInput=""
          ruleKind="block"
          onRuleInputChange={noop}
          onRuleKindChange={noop}
          onAddRule={noop}
          onRemoveRule={noop}
          onTrustSeedDomain={noop}
          onRefreshFeed={noopAsync}
        />
      )
    ).toBe('');

    const skeletonHtml = renderToStaticMarkup(<SkeletonCards count={2} />);
    expect(skeletonHtml).toContain('aria-busy="true"');
    expect((skeletonHtml.match(/card-atelier/g) ?? []).length).toBe(2);

    expect(hasCompletedOnboarding()).toBe(false);
    expect(
      renderToStaticMarkup(<OnboardingModal open={false} onClose={noop} onTrySampleScan={noop} />)
    ).toBe('');

    expect(parsePwaLaunchIntent('?tab=check&tool=qr')).toEqual({
      kind: 'shortcut',
      shortcutTab: 'check',
      shortcutTool: 'qr',
    });
    expect(parsePwaLaunchIntent('?tab=radar')).toEqual({
      kind: 'shortcut',
      shortcutTab: 'radar',
    });
    expect(parsePwaLaunchIntent('?title=Alert&text=Check+this&url=https://example.com')).toEqual({
      kind: 'text',
      text: 'Alert\nCheck this\nhttps://example.com',
    });
    expect(parsePwaLaunchIntent('')).toBeNull();

    const emptyVaultHtml = renderToStaticMarkup(
      <MobileVaultScreen
        services={services}
        neuralStatus={{ state: 'ready', progressPct: 100, detail: 'Active', modelName: 'MiniLM' }}
        documents={[]}
        deadlines={[]}
        checkHistory={[]}
        query=""
        filterType="all"
        pinnedOnly={false}
        autoFileEnabled={true}
        onToggleAutoFile={noop}
        onGmailAutoSync={noopAsync}
        onDisconnectGmail={noop}
        onScanScreenshotsNow={noopAsync}
        onQueryChange={noop}
        onFilterChange={noop}
        onPinnedOnlyChange={noop}
        onRefresh={noopAsync}
        onClearDocuments={noopAsync}
        onClearHistory={noopAsync}
        onSendToCheck={noop}
        onToast={noop}
      />
    );
    expect(emptyVaultHtml).toContain('Your Vault is ready');
    expect(emptyVaultHtml).toContain('Scan Document');

    const emptyRadarHtml = renderToStaticMarkup(
      <MobileRadarScreen
        services={services}
        deadlines={[]}
        onRefresh={noopAsync}
        onClearDeadlines={noopAsync}
        onToast={noop}
      />
    );
    expect(emptyRadarHtml).toContain('No deadlines in this filter');
    expect(emptyRadarHtml).toContain('Add Deadline');

    const profileTourHtml = renderToStaticMarkup(
      <ProfileTab
        section="overview"
        onSectionChange={noop}
        onBackFromProfile={noop}
        services={services}
        user={null}
        syncStatus={services.sync.getStatus()}
        neuralStatus={{ state: 'ready', progressPct: 100, detail: 'Active', modelName: 'MiniLM' }}
        activeTheme="atelier-ivory"
        pinEnabled={false}
        biometricEnabled={true}
        hasSyncPassphrase={false}
        autoFileEnabled={true}
        documents={[]}
        checkHistory={[]}
        query=""
        onToggleAutoFile={noop}
        onGmailAutoSync={noopAsync}
        onDisconnectGmail={noop}
        onScanScreenshotsNow={noopAsync}
        onQueryChange={noop}
        onRefresh={noopAsync}
        onClearHistory={noopAsync}
        onSendToCheck={noop}
        onOpenGuard={noop}
        onOpenVault={noop}
        onSelectTheme={noopAsync}
        onRestored={noopAsync}
        onSyncNow={noopAsync}
        onSetPin={noopAsync}
        onToggleBiometric={noopAsync}
        onSetSyncPassphrase={noopAsync}
        onStartTour={noop}
        onToast={noop}
      />
    );
    expect(profileTourHtml).toContain('App Tour');
  });
});
