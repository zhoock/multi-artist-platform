import { createSelector } from '@reduxjs/toolkit';

import type { RootState } from '@shared/model/appStore/types';

import { emptyConcertsState } from './types';

function concertsSlice(state: RootState) {
  return state.concerts ?? emptyConcertsState();
}

export const selectConcertsStatus = (state: RootState) => concertsSlice(state).status;
export const selectConcertsError = (state: RootState) => concertsSlice(state).error;
export const selectConcertsData = (state: RootState) => concertsSlice(state).data;

export const selectDashboardConcertsState = createSelector(
  [concertsSlice],
  (slice) => slice.dashboard
);

export const selectDashboardConcertsStatus = createSelector(
  [selectDashboardConcertsState],
  (dashboard) => dashboard.status
);

export const selectDashboardConcertsError = createSelector(
  [selectDashboardConcertsState],
  (dashboard) => dashboard.error
);

export const selectDashboardConcertsData = createSelector(
  [selectDashboardConcertsState],
  (dashboard) => dashboard.data
);
