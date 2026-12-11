import * as THREE from 'three';

import { universeClusterColorToCss } from './universe3dClusterColors';

export function createUniverse3dArtistCardGenreChip(
  genreLabel: string,
  genreColor: THREE.Color
): HTMLSpanElement {
  const genreChip = document.createElement('span');
  genreChip.className = 'universe3d-card__chip';

  const dot = document.createElement('span');
  dot.className = 'universe3d-card__chip-dot';
  dot.setAttribute('aria-hidden', 'true');
  dot.style.backgroundColor = universeClusterColorToCss(genreColor);

  const label = document.createElement('span');
  label.className = 'universe3d-card__chip-label';
  label.textContent = genreLabel;

  genreChip.append(dot, label);
  return genreChip;
}
