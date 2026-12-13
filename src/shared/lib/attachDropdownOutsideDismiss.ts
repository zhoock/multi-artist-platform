/**
 * Closes a dropdown/popover on press outside and suppresses the subsequent click
 * so elements under the panel (e.g. Hero navigate-home) do not activate.
 */
export type AttachDropdownOutsideDismissOptions = {
  container?: HTMLElement | null;
  isInside?: (target: Node) => boolean;
};

function normalizeOptions(
  input: HTMLElement | null | AttachDropdownOutsideDismissOptions
): AttachDropdownOutsideDismissOptions {
  if (input === null) return { container: null };
  if (input instanceof HTMLElement) return { container: input };
  return input;
}

function pressIsInside(target: Node, options: AttachDropdownOutsideDismissOptions): boolean {
  if (options.isInside?.(target)) return true;
  if (options.container?.contains(target)) return true;
  return false;
}

export function attachDropdownOutsideDismiss(
  containerOrOptions: HTMLElement | null | AttachDropdownOutsideDismissOptions,
  onDismiss: () => void
): () => void {
  const options = normalizeOptions(containerOrOptions);

  const onOutsidePointer = (event: MouseEvent | TouchEvent) => {
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (pressIsInside(target, options)) return;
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
