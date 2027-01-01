/** @jest-environment jsdom */

import type React from 'react';
import { describe, expect, test, jest, beforeEach } from '@jest/globals';
import { renderHook, act } from '@testing-library/react';

import { useRewind } from '../useRewind';

jest.mock('@shared/lib/hooks/useAppDispatch', () => ({
  useAppDispatch: () => jest.fn(),
}));

describe('useRewind track switch dedup', () => {
  const progressInputRef = { current: null } as React.RefObject<HTMLInputElement>;
  const isSeekingRef = { current: false };
  const seekProtectionUntilRef = { current: 0 };
  const showControls = jest.fn();
  const onSkip = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    isSeekingRef.current = false;
    seekProtectionUntilRef.current = 0;
  });

  test('invokes skip handler only once when end fires twice (mouseup + mouseleave)', () => {
    jest.useFakeTimers();
    const now = Date.now();
    jest.setSystemTime(now);

    const { result } = renderHook(() =>
      useRewind({
        isPlaying: true,
        time: { current: 10, duration: 180 },
        progressInputRef,
        isSeekingRef,
        seekProtectionUntilRef,
        showControls,
      })
    );

    act(() => {
      result.current.handleRewindStart('forward');
    });

    act(() => {
      jest.setSystemTime(now + 80);
      result.current.handleRewindEnd('forward', onSkip);
      result.current.handleRewindEnd('forward', onSkip);
    });

    expect(onSkip).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });
});
