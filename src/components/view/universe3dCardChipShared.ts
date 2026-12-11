export const UNIVERSE3D_CARD_CHIP_CLASS = 'universe3d-card__chip';
export const UNIVERSE3D_CARD_CHIP_DOT_CLASS = 'universe3d-card__chip-dot';
export const UNIVERSE3D_CARD_CHIP_DOT_SITE_ACCENT_CLASS = 'universe3d-card__chip-dot--site-accent';
export const UNIVERSE3D_CARD_CHIP_LABEL_CLASS = 'universe3d-card__chip-label';
export const UNIVERSE3D_CARD_CHIP_INTERACTIVE_CLASS = 'universe3d-card__chip--interactive';

export type Universe3dCardChipDotStyle =
  | { type: 'inlineColor'; cssColor: string }
  | { type: 'siteAccent' };

export function populateUniverse3dCardChipElement(
  chip: HTMLElement,
  label: string,
  dot: Universe3dCardChipDotStyle
): void {
  chip.replaceChildren();

  const dotEl = document.createElement('span');
  dotEl.className = UNIVERSE3D_CARD_CHIP_DOT_CLASS;
  dotEl.setAttribute('aria-hidden', 'true');
  if (dot.type === 'inlineColor') {
    dotEl.style.backgroundColor = dot.cssColor;
  } else {
    dotEl.classList.add(UNIVERSE3D_CARD_CHIP_DOT_SITE_ACCENT_CLASS);
  }

  const labelEl = document.createElement('span');
  labelEl.className = UNIVERSE3D_CARD_CHIP_LABEL_CLASS;
  labelEl.textContent = label;

  chip.append(dotEl, labelEl);
}
