/** @jest-environment jsdom */

import { readFileSync } from 'node:fs';
import { describe, expect, test } from '@jest/globals';

/**
 * Shared fullscreen popup shell (`album-comments-fullscreen`): MAP header bar + flex close.
 */
describe('album-comments fullscreen header close hit contract', () => {
  test('scss: header uses canonical flex bar (title + close siblings, no grid overlap)', () => {
    const albumCommentsStyles = readFileSync(
      'src/features/albumComments/ui/albumComments.scss',
      'utf8'
    );

    expect(albumCommentsStyles).toMatch(/&__header\s*\{[\s\S]*map-modal-header-bar-fullscreen/);
    expect(albumCommentsStyles).toMatch(/&__header-main\s*\{[\s\S]*map-modal-header-main/);
    expect(albumCommentsStyles).toMatch(/&__close\s*\{[\s\S]*map-modal-header-close/);
  });
});
