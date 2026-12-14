import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type MutableRefObject,
  type PointerEventHandler,
} from 'react';
import { useAppDispatch } from '@shared/lib/hooks/useAppDispatch';
import { playerActions } from '@features/player';
import { audioController } from '@features/player/model/lib/audioController';
import type { PlayerTimeState } from '@features/player/model/types/playerSchema';
import {
  applyNativeRangeFromClientX,
  captureRangePointer,
  releaseRangePointer,
} from '@shared/lib/nativeRangePointer';

const PROGRESS_CSS_VAR = '--progress-width';

type UseMiniPlayerSeekParams = {
  isPlaying: boolean;
  time: PlayerTimeState;
  progress: number;
  isSeekingRef: MutableRefObject<boolean>;
  seekProtectionUntilRef: MutableRefObject<number>;
};

function syncProgressVisual(el: HTMLInputElement, percent: number) {
  const clamped = Math.max(0, Math.min(100, percent));
  el.value = String(clamped);
  el.style.setProperty(PROGRESS_CSS_VAR, `${clamped}%`);
}

export function useMiniPlayerSeek({
  isPlaying,
  time,
  progress,
  isSeekingRef,
  seekProtectionUntilRef,
}: UseMiniPlayerSeekParams) {
  const dispatch = useAppDispatch();
  const progressInputRef = useRef<HTMLInputElement>(null);
  const progressRef = useRef(progress);
  const scrubbingRef = useRef(false);
  const [scrubValue, setScrubValue] = useState<number | null>(null);

  progressRef.current = progress;
  const displayProgress = scrubValue ?? progress;

  useEffect(() => {
    if (scrubbingRef.current) {
      return;
    }
    if (progressInputRef.current) {
      syncProgressVisual(progressInputRef.current, progress);
    }
  }, [progress]);

  const applyScrubVisual = useCallback((el: HTMLInputElement, clientX: number) => {
    const next = applyNativeRangeFromClientX(el, clientX, PROGRESS_CSS_VAR);
    if (next == null) return;
    setScrubValue(next);
  }, []);

  const beginScrub = useCallback(() => {
    scrubbingRef.current = true;
    dispatch(playerActions.setSeeking(true));
    isSeekingRef.current = true;
    seekProtectionUntilRef.current = Date.now() + 2000;
  }, [dispatch, isSeekingRef, seekProtectionUntilRef]);

  const commitSeekFromElement = useCallback(
    (el: HTMLInputElement) => {
      const duration = time.duration;
      if (!Number.isFinite(duration) || duration <= 0) {
        return;
      }

      const value = Number(el.value);
      const newTime = (value / 100) * duration;

      seekProtectionUntilRef.current = Date.now() + 2000;
      audioController.setCurrentTime(newTime);
      dispatch(playerActions.setCurrentTime(newTime));
      dispatch(playerActions.setTime({ current: newTime, duration }));
      dispatch(playerActions.setProgress(value));
      syncProgressVisual(el, value);
    },
    [dispatch, seekProtectionUntilRef, time.duration]
  );

  const finishScrubSession = useCallback(() => {
    scrubbingRef.current = false;
    setScrubValue(null);
    dispatch(playerActions.setSeeking(false));
    isSeekingRef.current = false;
    seekProtectionUntilRef.current = Date.now() + 1500;
  }, [dispatch, isSeekingRef, seekProtectionUntilRef]);

  const cancelScrub = useCallback(() => {
    const restore = progressRef.current;
    if (progressInputRef.current) {
      syncProgressVisual(progressInputRef.current, restore);
    }
    finishScrubSession();
  }, [finishScrubSession]);

  const commitScrub = useCallback(
    (el: HTMLInputElement) => {
      commitSeekFromElement(el);
      finishScrubSession();
      if (isPlaying) {
        dispatch(playerActions.play());
      }
    },
    [commitSeekFromElement, finishScrubSession, dispatch, isPlaying]
  );

  const handleProgressChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const duration = time.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;

      const value = Number(event.target.value);
      if (scrubbingRef.current) {
        setScrubValue(value);
        event.target.style.setProperty(PROGRESS_CSS_VAR, `${value}%`);
        return;
      }

      beginScrub();
      syncProgressVisual(event.target, value);
      commitSeekFromElement(event.target);
      finishScrubSession();
      if (isPlaying) {
        dispatch(playerActions.play());
      }
    },
    [time.duration, beginScrub, commitSeekFromElement, finishScrubSession, dispatch, isPlaying]
  );

  const progressPointerHandlers = useMemo(() => {
    const onPointerDown: PointerEventHandler<HTMLInputElement> = (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.stopPropagation();
      captureRangePointer(event.currentTarget, event.pointerId);
      beginScrub();
      applyScrubVisual(event.currentTarget, event.clientX);
    };

    const onPointerMove: PointerEventHandler<HTMLInputElement> = (event) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      applyScrubVisual(event.currentTarget, event.clientX);
    };

    const onPointerUp: PointerEventHandler<HTMLInputElement> = (event) => {
      releaseRangePointer(event.currentTarget, event.pointerId);
      if (!scrubbingRef.current) return;
      commitScrub(event.currentTarget);
    };

    const onPointerCancel: PointerEventHandler<HTMLInputElement> = (event) => {
      releaseRangePointer(event.currentTarget, event.pointerId);
      if (!scrubbingRef.current) return;
      cancelScrub();
    };

    return {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
    };
  }, [applyScrubVisual, beginScrub, cancelScrub, commitScrub]);

  return {
    progressInputRef,
    displayProgress,
    handleProgressChange,
    progressPointerHandlers,
  };
}
