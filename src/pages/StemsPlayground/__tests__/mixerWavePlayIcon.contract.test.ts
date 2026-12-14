/** @jest-environment jsdom */

import { readFileSync } from 'node:fs';
import { describe, expect, test } from '@jest/globals';

describe('Mixer wave play control icon color contract', () => {
  test('maps aria-pressed to accent play and neutral pause via design tokens', () => {
    const styles = readFileSync('src/pages/StemsPlayground/style.scss', 'utf8');
    const panel = readFileSync('src/pages/StemsPlayground/components/MixerPlayerPanel.tsx', 'utf8');

    expect(panel).toMatch(/aria-pressed=\{isPlaying\}/);
    expect(styles).toMatch(
      /&\[aria-pressed='false'\]:not\(:disabled\)[\s\S]*var\(--accent-color\)/
    );
    expect(styles).toMatch(
      /&\[aria-pressed='true'\]:not\(:disabled\)[\s\S]*var\(--button-color-hover\)/
    );
  });
});
