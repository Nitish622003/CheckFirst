import type { DeadlineRecord } from '../../core/domain/types';
import { buildIcsContent } from '../../core/engines/radarEngine';
import type { INotifier } from '../../core/ports/interfaces';

export class LocalNotifierAdapter implements INotifier {
  readonly channel = 'local-ics-and-notifications';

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
    if (typeof Notification === 'undefined') return false;
    if (Notification.permission === 'granted') return true;
    const perm = await Notification.requestPermission();
    return perm === 'granted';
  }

  async scheduleLocalPreview(deadline: DeadlineRecord): Promise<boolean> {
    const ok = await this.requestLocalNotificationPermission();
    if (!ok) return false;
    new Notification(`CheckFirst Radar: ${deadline.title}`, {
      body: `Due ${new Date(deadline.dueAtUtc).toLocaleDateString()} — tap Calendar export for phone alerts.`,
    });
    return true;
  }
}
