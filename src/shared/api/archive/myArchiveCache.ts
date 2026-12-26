/**
 * Кэш GET /api/my-archive: один inflight-запрос и результат на пользователя.
 * Provider подписки и вкладка «Коллекция» не должны дублировать тяжёлый handler.
 */

import { getAuthHeader, getUser, subscribeAuthSession } from '@shared/lib/auth';
import { fetchWithAuthSession } from '@shared/lib/authFetch';

import { ArchiveApiError, type MyArchiveData } from './types';

interface ApiEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: string;
  code?: string;
}

let cachedUserId: string | null = null;
let cachedArchive: MyArchiveData | null = null;
let inflightArchive: Promise<MyArchiveData> | null = null;

function cacheUserId(): string | null {
  if (typeof getUser !== 'function') return null;
  return getUser()?.id?.trim() || null;
}

async function readApiError(response: Response): Promise<ArchiveApiError> {
  const payload = (await response.json().catch(() => ({}))) as ApiEnvelope<unknown>;
  return new ArchiveApiError(
    payload.error || `HTTP error! status: ${response.status}`,
    'UNKNOWN',
    response.status
  );
}

async function fetchMyArchiveFromNetwork(): Promise<MyArchiveData> {
  const authHeader = getAuthHeader();
  if (!('Authorization' in authHeader)) {
    throw new ArchiveApiError('Authentication required', 'UNAUTHORIZED', 401);
  }

  const response = await fetchWithAuthSession('/api/my-archive', {
    headers: { ...authHeader },
  });

  if (!response.ok) {
    throw await readApiError(response);
  }

  const payload = (await response.json()) as ApiEnvelope<MyArchiveData>;
  if (!payload.success || !payload.data) {
    throw new ArchiveApiError(payload.error || 'Failed to load collection', 'UNKNOWN');
  }

  return payload.data;
}

export type GetMyArchiveOptions = {
  /** Пропустить кэш и сходить на сервер (фоновый refresh billing / silent refetch). */
  fresh?: boolean;
};

export function peekMyArchiveCache(): MyArchiveData | null {
  ensureCacheListeners();
  const userId = cacheUserId();
  if (!userId || cachedUserId !== userId || !cachedArchive) return null;
  return cachedArchive;
}

export function seedMyArchiveCache(data: MyArchiveData): void {
  const userId = cacheUserId();
  if (!userId) return;
  cachedUserId = userId;
  cachedArchive = data;
}

export function invalidateMyArchiveCache(): void {
  cachedUserId = null;
  cachedArchive = null;
  inflightArchive = null;
}

export async function getMyArchiveCached(options?: GetMyArchiveOptions): Promise<MyArchiveData> {
  ensureCacheListeners();
  const userId = cacheUserId();
  if (!userId) {
    return fetchMyArchiveFromNetwork();
  }

  const fresh = options?.fresh === true;
  if (!fresh && cachedArchive && cachedUserId === userId) {
    return cachedArchive;
  }

  if (inflightArchive) {
    return inflightArchive;
  }

  inflightArchive = fetchMyArchiveFromNetwork()
    .then((data) => {
      cachedUserId = userId;
      cachedArchive = data;
      return data;
    })
    .finally(() => {
      inflightArchive = null;
    });

  return inflightArchive;
}

let cacheListenersAttached = false;

function ensureCacheListeners(): void {
  if (cacheListenersAttached || typeof window === 'undefined') return;
  if (typeof subscribeAuthSession !== 'function') return;
  cacheListenersAttached = true;
  subscribeAuthSession(() => {
    invalidateMyArchiveCache();
  });
  window.addEventListener('archive:changed', () => {
    invalidateMyArchiveCache();
  });
}

/** @internal Только для тестов. */
export function __getMyArchiveCacheStateForTests(): {
  cachedUserId: string | null;
  hasCachedArchive: boolean;
  hasInflight: boolean;
} {
  return {
    cachedUserId,
    hasCachedArchive: cachedArchive !== null,
    hasInflight: inflightArchive !== null,
  };
}
