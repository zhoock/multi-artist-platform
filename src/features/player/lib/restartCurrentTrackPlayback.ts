import type { AppDispatch } from '@shared/model/appStore/types';
import { playerActions } from '@features/player/model/slice/playerSlice';
import { audioController } from '@features/player/model/lib/audioController';
import { restartQualifiedPlaySessionForSameTrack } from '@features/player/model/lib/qualifiedPlayTracker';

/** Seek the active HTMLAudioElement and Redux clock back to 0 without changing the queue. */
export function restartCurrentTrackPlayback(dispatch: AppDispatch, duration: number): void {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : NaN;

  dispatch(playerActions.setSeeking(false));
  dispatch(playerActions.setProgress(0));
  dispatch(playerActions.setTime({ current: 0, duration: safeDuration }));
  dispatch(playerActions.setCurrentTime(0));
  audioController.setCurrentTime(0);
  restartQualifiedPlaySessionForSameTrack();
}
