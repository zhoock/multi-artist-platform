import * as THREE from 'three';

import { universeClusterColorToCss } from './universe3dClusterColors';
import {
  populateUniverse3dCardChipElement,
  UNIVERSE3D_CARD_CHIP_CLASS,
} from './universe3dCardChipShared';

export function createUniverse3dArtistCardGenreChip(
  genreLabel: string,
  genreColor: THREE.Color
): HTMLSpanElement {
  const genreChip = document.createElement('span');
  genreChip.className = UNIVERSE3D_CARD_CHIP_CLASS;
  populateUniverse3dCardChipElement(genreChip, genreLabel, {
    type: 'inlineColor',
    cssColor: universeClusterColorToCss(genreColor),
  });
  return genreChip;
}
