import { describe, expect, test } from '@jest/globals';
import {
  desktopHeaderImagesFromStored,
  resolveArtistCardHeaderImageSources,
} from '../headerImagesProfile';

describe('headerImagesProfile', () => {
  test('desktopHeaderImagesFromStored keeps only the first non-empty entry', () => {
    expect(desktopHeaderImagesFromStored(['a.jpg', 'b.jpg'])).toEqual(['a.jpg']);
    expect(desktopHeaderImagesFromStored(['', 'c.jpg'])).toEqual(['c.jpg']);
    expect(desktopHeaderImagesFromStored([])).toEqual([]);
  });

  test('resolveArtistCardHeaderImageSources uses mobile on mobile viewport with desktop fallback', () => {
    expect(resolveArtistCardHeaderImageSources('m.jpg', ['d.jpg'], true)).toEqual(['m.jpg']);
    expect(resolveArtistCardHeaderImageSources(null, ['d.jpg'], true)).toEqual(['d.jpg']);
    expect(resolveArtistCardHeaderImageSources('m.jpg', ['d.jpg'], false)).toEqual(['d.jpg']);
  });
});
