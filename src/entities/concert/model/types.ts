import type { RequestStatus } from '@entities/article/model/types';

export type Concert = {
  id: string;
  concertId: string;
  city: string;
  venue: string;
  startsAt: string;
  doorsAt: string;
  ticketsUrl: string;
};

export type ConcertsState = {
  status: RequestStatus;
  error: string | null;
  data: Concert[];
  lastPublicArtistSlug: string | null;
  dashboard: {
    status: RequestStatus;
    error: string | null;
    data: Concert[];
  };
};

export const emptyConcertsState = (): ConcertsState => ({
  status: 'idle',
  error: null,
  data: [],
  lastPublicArtistSlug: null,
  dashboard: {
    status: 'idle',
    error: null,
    data: [],
  },
});
