/** @jest-environment jsdom */

import { describe, expect, jest, test, beforeEach } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';

import { MiniPlayer } from '../MiniPlayer';

jest.mock('@app/providers/lang', () => ({
  useLang: jest.fn(),
}));

jest.mock('@shared/lib/hooks/useAppSelector', () => ({
  useAppSelector: jest.fn(),
}));

import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';

const mockUseLang = useLang as jest.MockedFunction<typeof useLang>;
const mockUseAppSelector = useAppSelector as jest.MockedFunction<typeof useAppSelector>;

const noopForwardHandlers = {
  onMouseDown: jest.fn(),
  onMouseUp: jest.fn(),
  onMouseLeave: jest.fn(),
  onTouchStart: jest.fn(),
  onTouchEnd: jest.fn(),
};

const noopProgressControl = {
  progress: 35,
  seekEnabled: true,
  progressInputRef: { current: null },
  onProgressChange: jest.fn(),
  onProgressPointerDown: jest.fn(),
  onProgressPointerMove: jest.fn(),
  onProgressPointerUp: jest.fn(),
  onProgressPointerCancel: jest.fn(),
};

describe('MiniPlayer accessibility', () => {
  beforeEach(() => {
    mockUseAppSelector.mockReturnValue(null);
  });

  test('does not wrap transport buttons in role=button ancestor', () => {
    mockUseLang.mockReturnValue({ lang: 'en', setLang: jest.fn() });

    const { container } = render(
      <MiniPlayer
        title="Track title"
        isPlaying={false}
        onToggle={jest.fn()}
        onExpand={jest.fn()}
        forwardHandlers={noopForwardHandlers}
        progressControl={noopProgressControl}
      />
    );

    const transport = container.querySelector('.mini-player__controls');
    expect(transport).toBeTruthy();
    expect(transport?.closest('[role="button"]')).toBeNull();
    expect(container.querySelector('.mini-player[role="button"]')).toBeNull();
  });

  test('expand control has localized accessible name and keyboard activation', () => {
    mockUseLang.mockReturnValue({ lang: 'en', setLang: jest.fn() });
    const onExpand = jest.fn();

    render(
      <MiniPlayer
        title="Track title"
        isPlaying={false}
        onToggle={jest.fn()}
        onExpand={onExpand}
        forwardHandlers={noopForwardHandlers}
        progressControl={noopProgressControl}
      />
    );

    const expand = screen.getByRole('button', { name: 'Open full player' });
    expect(expand).toBeTruthy();
    fireEvent.click(expand);
    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  test('transport buttons keep accessible names in Russian', () => {
    mockUseLang.mockReturnValue({ lang: 'ru', setLang: jest.fn() });

    render(
      <MiniPlayer
        title="Трек"
        isPlaying={true}
        onToggle={jest.fn()}
        onExpand={jest.fn()}
        forwardHandlers={noopForwardHandlers}
        progressControl={noopProgressControl}
      />
    );

    expect(screen.getByRole('button', { name: 'Пауза' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Следующий трек' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Открыть полноэкранный плеер' })).toBeTruthy();
  });

  test('renders stacked artist and track labels when artist is provided', () => {
    mockUseLang.mockReturnValue({ lang: 'en', setLang: jest.fn() });

    const { container } = render(
      <MiniPlayer
        title="Beatles - Norwegian Wood"
        artist="Beatles"
        isPlaying={false}
        onToggle={jest.fn()}
        onExpand={jest.fn()}
        forwardHandlers={noopForwardHandlers}
        progressControl={noopProgressControl}
      />
    );

    expect(container.querySelector('.mini-player__title-stack')).toBeTruthy();
    expect(container.querySelector('.mini-player__title-line--artist')?.textContent).toBe(
      'Beatles'
    );
    expect(container.querySelector('.mini-player__title-line--track')?.textContent).toBe(
      'Norwegian Wood'
    );
  });

  test('more actions button opens context menu; root context menu is disabled', () => {
    mockUseLang.mockReturnValue({ lang: 'en', setLang: jest.fn() });
    const onExpand = jest.fn();
    const onOpenContextMenu = jest.fn();

    render(
      <MiniPlayer
        title="Track"
        isPlaying={false}
        onToggle={jest.fn()}
        onExpand={onExpand}
        forwardHandlers={noopForwardHandlers}
        onOpenContextMenu={onOpenContextMenu}
        progressControl={noopProgressControl}
      />
    );

    const root = document.querySelector('.mini-player');
    expect(root).toBeTruthy();

    const menuButton = screen.getByRole('button', { name: 'Mini player actions' });
    fireEvent.click(menuButton);
    expect(onOpenContextMenu).toHaveBeenCalledTimes(1);
    expect(menuButton.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(menuButton);
    expect(onOpenContextMenu).toHaveBeenCalledTimes(2);

    fireEvent.contextMenu(root!);
    expect(onOpenContextMenu).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: 'Open full player' }));
    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  test('play/pause label follows playing state', () => {
    mockUseLang.mockReturnValue({ lang: 'en', setLang: jest.fn() });

    const { rerender } = render(
      <MiniPlayer
        title="Track"
        isPlaying={false}
        onToggle={jest.fn()}
        onExpand={jest.fn()}
        forwardHandlers={noopForwardHandlers}
        progressControl={noopProgressControl}
      />
    );

    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();

    rerender(
      <MiniPlayer
        title="Track"
        isPlaying={true}
        onToggle={jest.fn()}
        onExpand={jest.fn()}
        forwardHandlers={noopForwardHandlers}
        progressControl={noopProgressControl}
      />
    );

    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
  });

  test('renders track progress range with accessible name', () => {
    mockUseLang.mockReturnValue({ lang: 'en', setLang: jest.fn() });

    render(
      <MiniPlayer
        title="Track"
        isPlaying={false}
        onToggle={jest.fn()}
        onExpand={jest.fn()}
        forwardHandlers={noopForwardHandlers}
        progressControl={noopProgressControl}
      />
    );

    expect(screen.getByRole('slider', { name: 'Track position' })).toBeTruthy();
  });
});
