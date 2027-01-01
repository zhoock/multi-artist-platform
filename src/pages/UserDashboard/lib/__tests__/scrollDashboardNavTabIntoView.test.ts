/** @jest-environment jsdom */

import { describe, expect, it, jest, beforeEach, afterEach } from '@jest/globals';

import { scrollDashboardNavTabIntoView } from '../scrollDashboardNavTabIntoView';

describe('scrollDashboardNavTabIntoView', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: jest.fn().mockImplementation(
        () =>
          ({
            matches: false,
            addEventListener: jest.fn(),
            removeEventListener: jest.fn(),
          }) as unknown as MediaQueryList
      ),
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('scrolls horizontally within padded nav bounds', () => {
    const scrollTo = jest.fn();
    const container = {
      scrollLeft: 0,
      scrollTo,
      parentElement: null,
      getBoundingClientRect: () => ({
        left: 0,
        right: 300,
        top: 0,
        bottom: 40,
        width: 300,
        height: 40,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    } as unknown as HTMLElement;

    jest.spyOn(window, 'getComputedStyle').mockReturnValue({
      paddingInlineStart: '18px',
      paddingInlineEnd: '18px',
    } as CSSStyleDeclaration);

    const button = {
      getBoundingClientRect: () => ({
        left: 250,
        right: 310,
        top: 0,
        bottom: 32,
        width: 60,
        height: 32,
        x: 250,
        y: 0,
        toJSON: () => ({}),
      }),
      parentElement: container,
    } as unknown as HTMLElement;

    scrollDashboardNavTabIntoView(button, container);

    expect(scrollTo).toHaveBeenCalledWith({
      left: 28,
      behavior: 'smooth',
    });
  });
});
