import type { UserNotificationItem } from '@shared/lib/userNotificationsApi';

export function formatCollectionGiftReceivedNotificationBody(
  notification: UserNotificationItem,
  bodyTemplate: string
): string {
  const name = notification.actorDisplayName?.trim() || '';
  const artist = notification.albumTitle?.trim() || '';
  return bodyTemplate.replace('{{name}}', name).replace('{{artist}}', artist);
}
