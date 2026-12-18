/** @jest-environment jsdom */

import { describe, expect, test, jest, beforeEach } from '@jest/globals';
import { act, renderHook } from '@testing-library/react';
import type { MutableRefObject, PointerEvent as ReactPointerEvent, RefObject } from 'react';

import { useMiniPlayerSeek } from '../useMiniPlayerSeek';
import { audioController } from '@features/player/model/lib/audioController';
import { playerActions } from '@features/player';

const dispatchMock = jest.fn();

jest.mock('@shared/lib/hooks/useAppDispatch', () => ({
  useAppDispatch: () => dispatchMock,
}));

jest.mock('@features/player/model/lib/audioController', () => ({
  audioController: {
    setCurrentTime: jest.fn(),
  },
}));

function fakeRange() {
  const el = document.createElement('input');
  el.type = 'range';
  el.min = '0';
  el.max = '100';
  el.step = '0.1';
  el.value = '20';
  const captured = new Set<number>();
  el.setPointerCapture = (id: number) => {
    captured.add(id);
  };
  el.releasePointerCapture = (id: number) => {
    captured.delete(id);
  };
  el.hasPointerCapture = (id: number) => captured.has(id);
  el.getBoundingClientRect = () =>
    ({
      left: 0,
      right: 100,
      width: 100,
      top: 0,
      bottom: 8,
      height: 8,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  return { el, captured };
}

function attachProgressInputRef(
  progressInputRef: RefObject<HTMLInputElement>,
  el: HTMLInputElement
): void {
  (progressInputRef as MutableRefObject<HTMLInputElement | null>).current = el;
}

function pointerEventFor(
  el: HTMLInputElement,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  clientX: number
): ReactPointerEvent<HTMLInputElement> {
  return {
    pointerId: 1,
    pointerType: 'touch',
    clientX,
    clientY: 4,
    button: 0,
    buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
    stopPropagation: jest.fn(),
    currentTarget: el,
  } as unknown as ReactPointerEvent<HTMLInputElement>;
}

describe('useMiniPlayerSeek', () => {
  const isSeekingRef = { current: false };
  const seekProtectionUntilRef = { current: 0 };

  beforeEach(() => {
    dispatchMock.mockReset();
    jest.mocked(audioController.setCurrentTime).mockReset();
    isSeekingRef.current = false;
    seekProtectionUntilRef.current = 0;
  });

  function renderSeekHook(progress = 20) {
    return renderHook(
      ({ progress: hookProgress }) =>
        useMiniPlayerSeek({
          isPlaying: true,
          time: { current: 40, duration: 200 },
          progress: hookProgress,
          isSeekingRef,
          seekProtectionUntilRef,
        }),
      { initialProps: { progress } }
    );
  }

  test('pointer drag updates display progress without seeking audio until pointerup', () => {
    const { result } = renderSeekHook(20);
    const { el } = fakeRange();
    act(() => {
      attachProgressInputRef(result.current.progressInputRef, el);
    });

    act(() => {
      result.current.progressPointerHandlers.onPointerDown(pointerEventFor(el, 'pointerdown', 60));
    });

    expect(dispatchMock).toHaveBeenCalledWith(playerActions.setSeeking(true));
    expect(audioController.setCurrentTime).not.toHaveBeenCalled();
    expect(result.current.displayProgress).toBe(60);
    expect(el.style.getPropertyValue('--progress-width')).toBe('60%');

    act(() => {
      result.current.progressPointerHandlers.onPointerMove(pointerEventFor(el, 'pointermove', 75));
    });

    expect(audioController.setCurrentTime).not.toHaveBeenCalled();
    expect(result.current.displayProgress).toBe(75);

    act(() => {
      result.current.progressPointerHandlers.onPointerUp(pointerEventFor(el, 'pointerup', 75));
    });

    expect(audioController.setCurrentTime).toHaveBeenCalledWith(150);
    expect(dispatchMock).toHaveBeenCalledWith(playerActions.setProgress(75));
    expect(dispatchMock).toHaveBeenCalledWith(playerActions.setSeeking(false));
    expect(result.current.displayProgress).toBe(20);
  });

  test('pointercancel restores redux progress without seeking', () => {
    const { result, rerender } = renderSeekHook(20);
    const { el } = fakeRange();
    act(() => {
      attachProgressInputRef(result.current.progressInputRef, el);
    });

    act(() => {
      result.current.progressPointerHandlers.onPointerDown(pointerEventFor(el, 'pointerdown', 80));
    });

    expect(result.current.displayProgress).toBe(80);

    rerender({ progress: 25 });

    act(() => {
      result.current.progressPointerHandlers.onPointerCancel(
        pointerEventFor(el, 'pointercancel', 80)
      );
    });

    expect(audioController.setCurrentTime).not.toHaveBeenCalled();
    expect(dispatchMock).toHaveBeenCalledWith(playerActions.setSeeking(false));
    expect(el.value).toBe('25');
    expect(el.style.getPropertyValue('--progress-width')).toBe('25%');
    expect(result.current.displayProgress).toBe(25);
  });

  test('external progress sync updates visual while not scrubbing', () => {
    const { result, rerender } = renderSeekHook(10);
    const { el } = fakeRange();
    act(() => {
      attachProgressInputRef(result.current.progressInputRef, el);
    });

    rerender({ progress: 42 });

    expect(el.value).toBe('42');
    expect(el.style.getPropertyValue('--progress-width')).toBe('42%');
    expect(result.current.displayProgress).toBe(42);
  });

  test('progress sync continues while global isSeeking (e.g. hold-to-seek on next)', () => {
    const { result, rerender } = renderSeekHook(10);
    const { el } = fakeRange();
    act(() => {
      attachProgressInputRef(result.current.progressInputRef, el);
      isSeekingRef.current = true;
    });

    rerender({ progress: 55 });

    expect(el.value).toBe('55');
    expect(el.style.getPropertyValue('--progress-width')).toBe('55%');
    expect(result.current.displayProgress).toBe(55);
  });
});
