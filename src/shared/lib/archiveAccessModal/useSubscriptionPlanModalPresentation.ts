import { useEffect, useRef, type RefObject } from 'react';

function resetPlanPickerScroll(dialog: HTMLDialogElement): void {
  dialog.scrollTop = 0;
  dialog.scrollLeft = 0;
  const body = dialog.querySelector('.subscription-plan-modal__body');
  if (body instanceof HTMLElement) {
    body.scrollTop = 0;
  }
}

/**
 * Native `<dialog showModal()>` on iOS Safari is misaligned when `useBodyScrollLock`
 * fixes `body { position: fixed; top: -scrollY }` — the top-layer dialog shifts off
 * the visual viewport while the backdrop stays put.
 *
 * Reset dialog/body scroll on open. Viewport height is synced on `<dialog>` via `LocalModal`.
 */
export function useSubscriptionPlanModalPresentation(
  dialogRef: RefObject<HTMLDialogElement | null>,
  onShow?: () => void
): void {
  const onShowRef = useRef(onShow);
  onShowRef.current = onShow;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleShow = () => {
      resetPlanPickerScroll(dialog);
      requestAnimationFrame(() => {
        resetPlanPickerScroll(dialog);
      });
      onShowRef.current?.();
    };

    dialog.addEventListener('show', handleShow);

    return () => {
      dialog.removeEventListener('show', handleShow);
    };
  }, [dialogRef]);
}
