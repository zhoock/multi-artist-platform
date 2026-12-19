import {
  assertOwnedAlbumAdditionalContentPath,
  assertOwnedAlbumAdditionalContentStagingPath,
} from '../album-additional-content-storage';
import {
  buildAlbumAdditionalContentStagingPath,
  buildAlbumAdditionalContentStoragePath,
} from '../../../../src/shared/lib/albums/albumAdditionalContent';

const USER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ALBUM = 'rubber-soul';

describe('album additional content storage path', () => {
  it('accepts canonical path for owner and album', () => {
    const path = buildAlbumAdditionalContentStoragePath(USER, ALBUM);
    expect(assertOwnedAlbumAdditionalContentPath(path, USER, ALBUM)).toBe(path);
  });

  it('rejects path for another album', () => {
    const path = buildAlbumAdditionalContentStoragePath(USER, 'other');
    expect(() => assertOwnedAlbumAdditionalContentPath(path, USER, ALBUM)).toThrow();
  });

  it('accepts canonical staging path for owner and album', () => {
    const path = buildAlbumAdditionalContentStagingPath(USER, ALBUM);
    expect(assertOwnedAlbumAdditionalContentStagingPath(path, USER, ALBUM)).toBe(path);
  });
});
