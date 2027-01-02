/** @jest-environment jsdom */

import { readFileSync } from 'node:fs';
import { describe, expect, test } from '@jest/globals';

describe('dashboard compact modal chrome height contract', () => {
  test('header and footer share the same min block size token', () => {
    const modalScss = readFileSync('src/scss/components/_modal.scss', 'utf8');
    const compactScss = readFileSync('src/scss/components/_dashboard-compact-modal.scss', 'utf8');

    expect(modalScss).toMatch(/--dashboard-compact-modal-chrome-block-size/);
    expect(modalScss).toMatch(
      /map-modal-header-metrics[\s\S]*min-block-size:\s*var\(--dashboard-compact-modal-chrome-block-size\)/
    );
    expect(compactScss).toMatch(
      /&__footer[\s\S]*dashboard-modal-footer[\s\S]*min-block-size:\s*var\(--dashboard-compact-modal-chrome-block-size\)/
    );
    expect(compactScss).toMatch(/padding-block:\s*calc\(var\(--ms-1\) - var\(--ms-02\)\)/);
  });

  test('modal header title resets body h2 vertical-rhythm margin', () => {
    const modalScss = readFileSync('src/scss/components/_modal.scss', 'utf8');
    const baseScss = readFileSync('src/scss/base/_base.scss', 'utf8');

    expect(modalScss).toMatch(/@if \$margin == 0/);
    expect(modalScss).toMatch(/@mixin map-modal-header-title[\s\S]*margin:\s*0;/);
    expect(baseScss).toMatch(
      /\.user-dashboard h2:not\(\.user-dashboard__title, \.dashboard-compact-modal__title\)/
    );
  });
});
