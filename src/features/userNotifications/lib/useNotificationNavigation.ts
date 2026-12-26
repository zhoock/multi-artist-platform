import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { resolveAlbumCommentNotificationPath } from '@features/albumComments';
import {
  isCollectionAddPublicActor,
  isListenerCollectionAddNotification,
} from './collectionAddNotification';
import type { RouteLang } from '@shared/lib/i18n/routeLang';
import { COLLECTION_DASHBOARD_PATH } from '@shared/lib/accountType';
import { primeDashboardModalSessionFromLocation } from '@shared/lib/dashboardModalBackground';
import { buildArtistPagePath, buildPublicAlbumPagePath } from '@shared/lib/seo/publicPagePaths';
import {
  patchUserNotificationRead,
  type UserNotificationItem,
} from '@shared/lib/userNotificationsApi';

export function useNotificationNavigation(lang: RouteLang) {
  const navigate = useNavigate();
  const location = useLocation();

  const openNotification = useCallback(
    async (
      notification: UserNotificationItem,
      options?: { onUnreadCount?: (count: number) => void; beforeNavigate?: () => void }
    ) => {
      if (isListenerCollectionAddNotification(notification)) {
        return;
      }
      if (!notification.isRead) {
        try {
          const { unreadCount } = await patchUserNotificationRead(notification.id);
          options?.onUnreadCount?.(unreadCount);
        } catch {
          /* navigation still proceeds */
        }
      }
      if (notification.type === 'collection_add' && isCollectionAddPublicActor(notification)) {
        options?.beforeNavigate?.();
        navigate(buildArtistPagePath(lang, notification.artistSlug!.trim()));
        return;
      }

      if (
        notification.type === 'collection_gift_received' ||
        notification.type === 'collection_exchange_received'
      ) {
        options?.beforeNavigate?.();
        const dashboardLocation = {
          ...location,
          pathname: COLLECTION_DASHBOARD_PATH,
          state: { backgroundLocation: location },
        };
        primeDashboardModalSessionFromLocation(dashboardLocation);
        // Dashboard routes are unprefixed (/dashboard/*); /ru/dashboard/* drops location.state on redirect.
        navigate(COLLECTION_DASHBOARD_PATH, {
          state: { backgroundLocation: location },
        });
        return;
      }

      if (notification.type === 'album_purchase') {
        const albumId = notification.albumId?.trim() ?? '';
        const artistSlug = notification.artistSlug?.trim() ?? '';
        if (albumId && artistSlug) {
          options?.beforeNavigate?.();
          navigate(buildPublicAlbumPagePath(lang, albumId, artistSlug));
          return;
        }
      }

      const path = resolveAlbumCommentNotificationPath(lang, {
        kind: 'album',
        albumId: notification.albumId ?? '',
        artistSlug: notification.artistSlug ?? '',
        commentId: notification.commentId ?? '',
      });
      options?.beforeNavigate?.();
      navigate(path);
    },
    [lang, location, navigate]
  );

  return { openNotification };
}
