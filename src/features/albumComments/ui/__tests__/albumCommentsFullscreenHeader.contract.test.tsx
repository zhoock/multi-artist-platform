/** @jest-environment jsdom */

import { readFileSync } from 'node:fs';
import { describe, expect, test } from '@jest/globals';

/**
 * Shared fullscreen popup shell (`album-comments-fullscreen`): MAP header grid bar + content-column title layer.
 */
describe('album-comments fullscreen header close hit contract', () => {
  test('scss: header uses canonical grid bar (content-aligned title layer + close slot)', () => {
    const albumCommentsStyles = readFileSync(
      'src/features/albumComments/ui/albumComments.scss',
      'utf8'
    );
    const modalScss = readFileSync('src/scss/components/_modal.scss', 'utf8');

    expect(albumCommentsStyles).toMatch(/&__header\s*\{[\s\S]*map-modal-header-bar-fullscreen/);
    expect(albumCommentsStyles).toMatch(
      /&__header-main\s*\{[\s\S]*map-modal-header-main-fullscreen/
    );
    expect(albumCommentsStyles).toMatch(/&__close\s*\{[\s\S]*map-modal-header-close-fullscreen/);
    expect(modalScss).toMatch(
      /map-modal-header-bar-fullscreen[\s\S]*grid-template-columns:\s*1fr auto 1fr/
    );
  });
});
