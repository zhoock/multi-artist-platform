import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';

import type { RootState } from '@shared/model/appStore/types';
import { buildApiUrl } from '@shared/lib/artistQuery';
import { shouldUsePublicArtistCatalogInRedux } from '@shared/lib/dashboardModalBackground';
import { isDashboardPathname } from '@shared/lib/publicArtistContext';
import { selectPublicArtistSlug } from '@shared/model/currentArtist';

import { readJsonFromApiResponse } from '@shared/lib/errors/apiError';

import type { Concert, ConcertsState } from './types';

const initialState: ConcertsState = {
  status: 'idle',
  error: null,
  data: [],
  lastPublicArtistSlug: null,
  dashboard: {
    status: 'idle',
    error: null,
    data: [],
  },
};

export type FetchConcertsArg = {
  publicArtistSlug?: string | null;
  force?: boolean;
  ownerDashboard?: boolean;
  forcePublicCatalog?: boolean;
};

function isOwnerDashboardConcertsFetch(arg: FetchConcertsArg): boolean {
  if (arg.forcePublicCatalog) return false;
  if (arg.ownerDashboard) return true;
  return isDashboardPathname() && !shouldUsePublicArtistCatalogInRedux();
}

function shouldFetchPublicArtistCatalog(arg: FetchConcertsArg): boolean {
  if (arg.forcePublicCatalog) return true;
  if (isOwnerDashboardConcertsFetch(arg)) return false;
  return shouldUsePublicArtistCatalogInRedux();
}

function resolveSlug(arg: FetchConcertsArg, getState: () => RootState): string {
  if (arg.publicArtistSlug !== undefined && arg.publicArtistSlug !== null) {
    return String(arg.publicArtistSlug).trim();
  }
  return selectPublicArtistSlug(getState())?.trim() ?? '';
}

function normalizeConcert(raw: unknown): Concert | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const city = String(row.city ?? '').trim();
  const venue = String(row.venue ?? '').trim();
  const startsAt = String(row.startsAt ?? '').trim();
  if (!city || !venue || !startsAt) return null;

  return {
    id: String(row.id ?? row.concertId ?? ''),
    concertId: String(row.concertId ?? ''),
    city,
    venue,
    startsAt,
    doorsAt: String(row.doorsAt ?? startsAt).trim(),
    ticketsUrl: String(row.ticketsUrl ?? '').trim(),
  };
}

export const fetchConcerts = createAsyncThunk<
  { concerts: Concert[]; lastPublicArtistSlug: string; writeTarget: 'catalog' | 'dashboard' },
  FetchConcertsArg,
  { rejectValue: string; state: RootState }
>('concerts/fetch', async (arg, { signal, rejectWithValue, getState }) => {
  const ownerDashboard = isOwnerDashboardConcertsFetch(arg);
  const usePublicCatalog = shouldFetchPublicArtistCatalog(arg);
  const slug = usePublicCatalog ? resolveSlug(arg, getState) : '';

  if (!ownerDashboard && (!slug || !usePublicCatalog)) {
    return { concerts: [], lastPublicArtistSlug: slug, writeTarget: 'catalog' as const };
  }

  try {
    const { getAuthHeader } = await import('@shared/lib/auth');
    const { fetchWithAuthSession } = await import('@shared/lib/authFetch');
    const authHeader = ownerDashboard ? getAuthHeader() : {};

    const url = ownerDashboard
      ? buildApiUrl(
          '/api/concerts-api',
          { owner: 'true', includeUnpublished: 'true' },
          { includeArtist: false }
        )
      : buildApiUrl('/api/concerts-api', undefined, {
          includeArtist: true,
          artistSlugOverride: slug,
          forceArtistQuery: true,
        });

    const response = await fetchWithAuthSession(url, {
      signal,
      cache: 'no-cache',
      headers: {
        'Cache-Control': 'no-cache',
        ...authHeader,
      },
    });

    if (!ownerDashboard && response.status === 404) {
      return { concerts: [], lastPublicArtistSlug: slug, writeTarget: 'catalog' as const };
    }

    if (!response.ok) {
      return rejectWithValue(`concerts_fetch_${response.status}`);
    }

    const payload = await readJsonFromApiResponse(response);
    const envelope =
      payload && typeof payload === 'object' && !Array.isArray(payload)
        ? (payload as { data?: unknown })
        : null;
    const rawList = Array.isArray(payload) ? payload : envelope?.data;
    const list = Array.isArray(rawList) ? rawList : [];
    const concerts: Concert[] = [];
    for (const entry of list) {
      const normalized = normalizeConcert(entry);
      if (normalized) concerts.push(normalized);
    }

    return {
      concerts,
      lastPublicArtistSlug: slug,
      writeTarget: ownerDashboard ? ('dashboard' as const) : ('catalog' as const),
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return rejectWithValue('aborted');
    }
    const message = error instanceof Error ? error.message : String(error);
    return rejectWithValue(message);
  }
});

const concertsSlice = createSlice({
  name: 'concerts',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchConcerts.pending, (state, action) => {
        const ownerDashboard = isOwnerDashboardConcertsFetch(action.meta.arg);
        if (ownerDashboard) {
          state.dashboard.status = 'loading';
          state.dashboard.error = null;
          return;
        }
        state.error = null;
        const backgroundRefetch = Boolean(action.meta.arg.force) && state.status === 'succeeded';
        if (!backgroundRefetch) {
          state.status = 'loading';
        }
      })
      .addCase(fetchConcerts.fulfilled, (state, action) => {
        const { concerts, lastPublicArtistSlug, writeTarget } = action.payload;
        if (writeTarget === 'dashboard') {
          state.dashboard.data = concerts;
          state.dashboard.status = 'succeeded';
          state.dashboard.error = null;
          return;
        }
        state.data = concerts;
        state.status = 'succeeded';
        state.error = null;
        state.lastPublicArtistSlug = lastPublicArtistSlug;
      })
      .addCase(fetchConcerts.rejected, (state, action) => {
        if (action.payload === 'aborted') return;
        const ownerDashboard = isOwnerDashboardConcertsFetch(action.meta.arg);
        const message = action.payload ?? 'failed';
        if (ownerDashboard) {
          state.dashboard.status = 'failed';
          state.dashboard.error = message;
          state.dashboard.data = [];
          return;
        }
        state.status = 'failed';
        state.error = message;
        state.data = [];
      });
  },
});

export const concertsReducer = concertsSlice.reducer;
