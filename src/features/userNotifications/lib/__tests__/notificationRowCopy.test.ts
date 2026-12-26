import {
  notificationRowBody,
  notificationRowTitle,
  type UserNotificationRowCopy,
} from '../notificationRowCopy';
import type { UserNotificationItem } from '@shared/lib/userNotificationsApi';

const copy: UserNotificationRowCopy = {
  commentTitle: 'New comment',
  commentReplyTitle: 'Reply to your comment',
  commentBodyTemplate: 'On album «{{title}}»',
  likeTitle: 'New like',
  likeBodyTemplate: 'Someone liked your comment on «{{title}}»',
  collectionAddTitle: 'Collection',
  collectionAddBody: 'Another listener added you to their collection',
  collectionAddByArtistBody: '{{name}} added you to their collection',
  albumPurchaseTitle: 'Album purchase',
  albumPurchaseBody: 'Your album “{{title}}” was purchased',
  collectionGiftReceivedTitle: 'Gift',
  collectionGiftReceivedBody: '{{name}} gifted you the «{{artist}}» card',
  collectionExchangeReceivedTitle: 'Exchange',
  collectionExchangeReceivedBody: '{{name}} offered to exchange the «{{artist}}» card',
};

const base: UserNotificationItem = {
  id: 'n1',
  type: 'comment',
  commentId: 'c1',
  albumId: '23',
  artistSlug: 'beatles',
  albumTitle: 'Rubber Soul',
  actorUserId: 'a1',
  isRead: false,
  createdAt: new Date().toISOString(),
};

describe('notificationRowCopy', () => {
  test('comment_reply uses reply title', () => {
    const item = { ...base, type: 'comment_reply' as const };
    expect(notificationRowTitle(item, copy)).toBe('Reply to your comment');
  });

  test('comment_like uses like strings', () => {
    const item = { ...base, type: 'comment_like' as const };
    expect(notificationRowTitle(item, copy)).toBe('New like');
    expect(notificationRowBody(item, copy)).toBe('Someone liked your comment on «Rubber Soul»');
  });

  test('collection_add from listener uses anonymous collection body', () => {
    const item = {
      ...base,
      type: 'collection_add' as const,
      commentId: null,
      albumId: null,
      artistSlug: null,
      albumTitle: null,
      actorUserId: null,
    };
    expect(notificationRowTitle(item, copy)).toBe('Collection');
    expect(notificationRowBody(item, copy)).toBe('Another listener added you to their collection');
  });

  test('album_purchase RU/EN body template with album title', () => {
    const enItem: UserNotificationItem = {
      ...base,
      type: 'album_purchase',
      commentId: null,
      actorUserId: null,
      albumTitle: 'Rubber Soul',
    };
    expect(notificationRowTitle(enItem, copy)).toBe('Album purchase');
    expect(notificationRowBody(enItem, copy)).toBe('Your album “Rubber Soul” was purchased');

    const ruCopy: UserNotificationRowCopy = {
      ...copy,
      albumPurchaseTitle: 'Покупка альбома',
      albumPurchaseBody: 'Ваш альбом «{{title}}» был куплен',
    };
    expect(notificationRowTitle(enItem, ruCopy)).toBe('Покупка альбома');
    expect(notificationRowBody(enItem, ruCopy)).toBe('Ваш альбом «Rubber Soul» был куплен');
  });

  test('collection_gift_received formats sender and artist names', () => {
    const item: UserNotificationItem = {
      ...base,
      type: 'collection_gift_received',
      commentId: null,
      albumId: null,
      artistSlug: 'beatles',
      albumTitle: 'Beatles',
      actorUserId: null,
      actorDisplayName: 'Maria',
    };
    expect(notificationRowTitle(item, copy)).toBe('Gift');
    expect(notificationRowBody(item, copy)).toBe('Maria gifted you the «Beatles» card');
  });

  test('collection_add from artist uses artist body with name', () => {
    const item = {
      ...base,
      type: 'collection_add' as const,
      commentId: null,
      albumId: null,
      artistSlug: 'artem-k',
      albumTitle: null,
      actorUserId: null,
      actorDisplayName: 'Artem K.',
    };
    expect(notificationRowBody(item, copy)).toBe('Artem K. added you to their collection');
  });
});
