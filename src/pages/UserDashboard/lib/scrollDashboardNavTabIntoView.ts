function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Scroll a dashboard tab nav button into view, inset to the nav strip padding (aligned with content). */
export function scrollDashboardNavTabIntoView(
  element: HTMLElement,
  scrollContainer?: HTMLElement | null
): void {
  const container = scrollContainer ?? element.parentElement;
  const behavior = prefersReducedMotion() ? 'auto' : 'smooth';

  if (!container) {
    element.scrollIntoView({
      behavior,
      block: 'nearest',
      inline: 'nearest',
    });
    return;
  }

  const style = getComputedStyle(container);
  const padStart = Number.parseFloat(style.paddingInlineStart) || 0;
  const padEnd = Number.parseFloat(style.paddingInlineEnd) || 0;

  const containerRect = container.getBoundingClientRect();
  const elementRect = element.getBoundingClientRect();

  const viewLeft = containerRect.left + padStart;
  const viewRight = containerRect.right - padEnd;

  let delta = 0;
  if (elementRect.right > viewRight) {
    delta = elementRect.right - viewRight;
  } else if (elementRect.left < viewLeft) {
    delta = elementRect.left - viewLeft;
  }

  if (delta === 0) {
    return;
  }

  container.scrollTo({
    left: container.scrollLeft + delta,
    behavior,
  });
}
