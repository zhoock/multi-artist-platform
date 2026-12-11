/** @jest-environment jsdom */

import { describe, expect, test } from '@jest/globals';
import { render } from '@testing-library/react';

import { Universe3dCardChip } from '../Universe3dCardChip';

describe('Universe3dCardChip', () => {
  test('renders site accent dot class without inline color', () => {
    const { container } = render(<Universe3dCardChip label="Stems" dot={{ type: 'siteAccent' }} />);

    const dot = container.querySelector('.universe3d-card__chip-dot');
    expect(dot?.classList.contains('universe3d-card__chip-dot--site-accent')).toBe(true);
    expect((dot as HTMLElement).style.backgroundColor).toBe('');
  });

  test('adds interactive class when onClick is provided', () => {
    const { container } = render(
      <Universe3dCardChip
        label="Grunge"
        dot={{ type: 'inlineColor', cssColor: '#ff8a47' }}
        onClick={() => {}}
      />
    );

    expect(container.querySelector('.universe3d-card__chip--interactive')).not.toBeNull();
  });
});
