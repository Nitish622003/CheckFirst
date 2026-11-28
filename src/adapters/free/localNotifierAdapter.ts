import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { DeadlineRecord } from '../../core/domain/types';
import { buildIcsContent } from '../../core/engines/radarEngine';
import type { INotifier } from '../../core/ports/interfaces';

export class LocalNotifierAdapter implements INotifier {
  readonly channel = 'capacitor-and-ics-notifications';

  downloadIcs(deadline: DeadlineRecord): void {
    const ics = buildIcsContent(deadline);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `checkfirst-${deadline.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 36)}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  async requestLocalNotificationPermission(): Promise<boolean> {
    if (Capacitor.isNativePlatform()) {
      const res = await LocalNotifications.requestPermissions();
      return res.display === 'granted';
    }
    if (typeof Notification === 'undefined') return false;
    if (Notification.permission === 'granted') return true;
    const perm = await Notification.requestPermission();
    return perm === 'granted';
  }

  async scheduleLocalPreview(deadline: DeadlineRecord): Promise<boolean> {
    const ok = await this.requestLocalNotificationPermission();
    if (!ok) return false;
    if (Capacitor.isNativePlatform()) {
      const fireAt = new Date(Math.max(Date.now() + 5000, new Date(deadline.dueAtUtc).getTime() - 2 * 86_400_000));
      await LocalNotifications.schedule({
        notifications: [
          {
            id: Math.abs(deadline.id.split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)) % 2_000_000_000,
            title: `CheckFirst Radar: ${deadline.title}`,
            body: `Due ${new Date(deadline.dueAtUtc).toLocaleDateString()} — review or cancel before deadline.`,
            schedule: { at: fireAt },
          },
        ],
      });
      return true;
    }
    new Notification(`CheckFirst Radar: ${deadline.title}`, {
      body: `Due ${new Date(deadline.dueAtUtc).toLocaleDateString()} — tap Calendar export for phone alerts.`,
    });
    return true;
  }
}
