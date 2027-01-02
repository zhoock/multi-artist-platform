export function openNativeDatePicker(input: HTMLInputElement | null | undefined): void {
  if (!input || input.disabled) return;
  if (typeof input.showPicker !== 'function') return;
  try {
    input.showPicker();
  } catch {
    // Chromium throws InvalidStateError when the picker is already open.
  }
}
