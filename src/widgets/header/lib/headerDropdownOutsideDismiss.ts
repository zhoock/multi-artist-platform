/**
 * Closes a header dropdown on press outside its container and suppresses the
 * subsequent click so elements under the panel (e.g. Hero navigate-home) do not activate.
 */
export function attachHeaderDropdownOutsideDismiss(
  container: HTMLElement | null,
  onDismiss: () => void
): () => void {
  const onOutsidePointer = (event: MouseEvent | TouchEvent) => {
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (container?.contains(target)) return;
    event.preventDefault();
    event.stopPropagation();
    onDismiss();

    const suppressClick = (clickEvent: MouseEvent) => {
      clickEvent.preventDefault();
      clickEvent.stopPropagation();
      document.removeEventListener('click', suppressClick, true);
    };
    document.addEventListener('click', suppressClick, true);
  };

  document.addEventListener('mousedown', onOutsidePointer, true);
  document.addEventListener('touchstart', onOutsidePointer, { capture: true, passive: false });

  return () => {
    document.removeEventListener('mousedown', onOutsidePointer, true);
    document.removeEventListener('touchstart', onOutsidePointer, true);
  };
}
