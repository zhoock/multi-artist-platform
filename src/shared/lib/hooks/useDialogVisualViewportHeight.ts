import { useEffect, useRef, type RefObject } from 'react';

/** Set on `<dialog>` while open; consumed by popup compact-modal viewport SCSS. */
export const POPUP_VISUAL_VIEWPORT_HEIGHT_VAR = '--popup-visual-viewport-height';

export function setDialogVisualViewportHeight(
  dialog: HTMLElement,
  cssVarName: string = POPUP_VISUAL_VIEWPORT_HEIGHT_VAR
): void {
  const height = window.visualViewport?.height ?? window.innerHeight;
  dialog.style.setProperty(cssVarName, `${Math.round(height)}px`);
}

export function clearDialogVisualViewportHeight(
  dialog: HTMLElement,
  cssVarName: string = POPUP_VISUAL_VIEWPORT_HEIGHT_VAR
): void {
  dialog.style.removeProperty(cssVarName);
}

/**
 * Pin dialog block-size to `visualViewport.height` while open (keyboard / mobile browser chrome).
 */
export function useDialogVisualViewportHeight(
  dialogRef: RefObject<HTMLDialogElement | null>,
  enabled: boolean,
  cssVarName: string = POPUP_VISUAL_VIEWPORT_HEIGHT_VAR
): void {
  const cssVarRef = useRef(cssVarName);
  cssVarRef.current = cssVarName;

  useEffect(() => {
    if (!enabled) return;

    const dialog = dialogRef.current;
    if (!dialog) return;

    const varName = cssVarRef.current;

    const sync = () => {
      if (!dialog.open) return;
      setDialogVisualViewportHeight(dialog, varName);
    };

    const handleShow = () => {
      dialog.scrollTop = 0;
      dialog.scrollLeft = 0;
      sync();
      requestAnimationFrame(sync);
    };

    const handleClose = () => {
      clearDialogVisualViewportHeight(dialog, varName);
    };

    dialog.addEventListener('show', handleShow);
    dialog.addEventListener('close', handleClose);
    window.visualViewport?.addEventListener('resize', sync);
    window.visualViewport?.addEventListener('scroll', sync);

    if (dialog.open) {
      sync();
    }

    return () => {
      dialog.removeEventListener('show', handleShow);
      dialog.removeEventListener('close', handleClose);
      window.visualViewport?.removeEventListener('resize', sync);
      window.visualViewport?.removeEventListener('scroll', sync);
      clearDialogVisualViewportHeight(dialog, varName);
    };
  }, [dialogRef, enabled, cssVarName]);
}
