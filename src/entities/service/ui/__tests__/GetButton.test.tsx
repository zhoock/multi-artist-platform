/** @jest-environment jsdom */

import { describe, expect, test } from '@jest/globals';
import { render, screen } from '@testing-library/react';

import { GetButton } from '../GetButton';

describe('GetButton', () => {
  test('opens aggregator URLs in a new tab with noopener', () => {
    render(
      <ul>
        <GetButton
          buttonClass="icon-spotify"
          buttonUrl="https://open.spotify.com/album/1"
          buttonText="Spotify"
          showExternalLinkIcon
        />
      </ul>
    );

    const link = screen.getByRole('link', { name: 'Spotify' });
    expect(link).toHaveAttribute('href', 'https://open.spotify.com/album/1');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
