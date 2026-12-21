import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const mockNavigate = jest.fn();
const mockBootstrap = jest.fn();
const mockDispatch = jest.fn();

jest.mock('@shared/lib/hooks/useAppDispatch', () => ({
  useAppDispatch: () => mockDispatch,
}));

jest.mock('react-router-dom', () => {
  const actual = jest.requireActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

jest.mock('@shared/lib/bootstrapPublicArtistPageSurfaces', () => ({
  bootstrapPublicArtistPageSurfaces: (...args: unknown[]) => mockBootstrap(...args),
}));

import { StemsPlaygroundVisitorEmptyState } from '../StemsPlaygroundVisitorEmptyState';

describe('StemsPlaygroundVisitorEmptyState', () => {
  it('bootstraps artist surfaces and navigates to the public artist page', () => {
    mockNavigate.mockClear();
    mockBootstrap.mockClear();
    mockDispatch.mockClear();

    render(
      <MemoryRouter>
        <StemsPlaygroundVisitorEmptyState
          ui={{
            menu: {},
            buttons: {},
            titles: {},
            stems: {
              emptyTitle: 'Стемы пока недоступны',
              emptyDescription: 'Артист ещё не опубликовал стемы.',
              emptyGoToArtist: 'Перейти к артисту',
            },
          }}
          artistSlug="beatles"
          artistHubPath="/ru?artist=beatles"
        />
      </MemoryRouter>
    );

    expect(document.querySelector('.service-page-layout')).toBeTruthy();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Стемы пока недоступны' })
    ).toBeInTheDocument();
    expect(screen.getByText('Артист ещё не опубликовал стемы.')).toBeInTheDocument();
    expect(document.querySelector('.artist-page-builder-block')).not.toBeInTheDocument();

    const actionButton = screen.getByRole('button', { name: 'Перейти к артисту' });
    expect(actionButton).toHaveClass('service-content__button');

    fireEvent.click(actionButton);

    expect(mockBootstrap).toHaveBeenCalledWith(mockDispatch, 'beatles');
    expect(mockNavigate).toHaveBeenCalledWith('/ru?artist=beatles', { replace: false });
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
