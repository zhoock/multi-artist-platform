/** @jest-environment jsdom */

import { describe, expect, test } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Share } from '../Share';

describe('Share accessibility', () => {
  test('toggle button expands menu and exposes popup semantics', async () => {
    const user = userEvent.setup();
    render(<Share url="https://example.com/album/demo" />);

    const toggle = screen.getByRole('button', { name: 'Поделиться' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-haspopup', 'menu');

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Поделиться на Facebook' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Поделиться на Twitter' })).toBeTruthy();
  });

  test('facebook and twitter open in a new tab', async () => {
    const user = userEvent.setup();
    render(<Share url="https://example.com/track/1" />);

    await user.click(screen.getByRole('button', { name: 'Поделиться' }));

    const facebook = screen.getByRole('link', { name: 'Поделиться на Facebook' });
    expect(facebook).toHaveAttribute('target', '_blank');
    expect(facebook).toHaveAttribute('rel', 'noopener noreferrer');
    expect(facebook.getAttribute('href')).toContain(
      encodeURIComponent('https://example.com/track/1')
    );

    const twitter = screen.getByRole('link', { name: 'Поделиться на Twitter' });
    expect(twitter).toHaveAttribute('target', '_blank');
    expect(twitter).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
