import { describe, expect, test, jest, beforeEach } from '@jest/globals';
import { configureStore } from '@reduxjs/toolkit';

import { playerReducer, playerActions } from '@features/player';
import { restartCurrentTrackPlayback } from '../restartCurrentTrackPlayback';

jest.mock('@features/player/model/lib/audioController', () => ({
  audioController: {
    setCurrentTime: jest.fn(),
  },
}));

jest.mock('@features/player/model/lib/qualifiedPlayTracker', () => ({
  restartQualifiedPlaySessionForSameTrack: jest.fn(),
}));

import { audioController } from '@features/player/model/lib/audioController';

describe('restartCurrentTrackPlayback', () => {
  beforeEach(() => {
    jest.mocked(audioController.setCurrentTime).mockClear();
  });

  test('resets progress and audio position to the start', () => {
    const store = configureStore({ reducer: { player: playerReducer } });
    store.dispatch(playerActions.setProgress(44));
    store.dispatch(playerActions.setTime({ current: 90, duration: 200 }));

    restartCurrentTrackPlayback(store.dispatch, 200);

    const player = store.getState().player;
    expect(player.progress).toBe(0);
    expect(player.time.current).toBe(0);
    expect(player.time.duration).toBe(200);
    expect(audioController.setCurrentTime).toHaveBeenCalledWith(0);
  });
});
