/** @jest-environment jsdom */

import { readFileSync } from 'node:fs';
import { describe, expect, test } from '@jest/globals';

describe('Navigation mixer icon active styling contract', () => {
  test('uses accent token for route-active mixer link; preserves header hover tokens', () => {
    const styles = readFileSync('src/features/navigation/ui/style.scss', 'utf8');
    const navigation = readFileSync('src/features/navigation/ui/Navigation.tsx', 'utf8');

    expect(navigation).toMatch(/mixerNavActive = isStemsLoaderPath\(location\.pathname\)/);
    expect(navigation).toMatch(/active: mixerNavActive/);
    expect(styles).toMatch(/\.header__link\.active[\s\S]*var\(--accent-color\)/);
    expect(styles).toMatch(/\.header__link\.active:hover[\s\S]*--links-header-color-hover/);
    expect(styles).toMatch(
      /@include link-colors\(\s*--links-header-color,\s*--links-header-color-hover,\s*false/
    );
  });
});
