import {
  albumAdditionalContentFileTooLargeMessage,
  mapAlbumAdditionalContentApiError,
  resolveAdditionalContentErrorMessage,
} from '../albumAdditionalContentErrors';

describe('albumAdditionalContentErrors', () => {
  it('localizes file too large', () => {
    expect(albumAdditionalContentFileTooLargeMessage('en')).toContain('50');
    expect(albumAdditionalContentFileTooLargeMessage('ru')).toContain('50');
  });

  it('maps API too large message', () => {
    expect(mapAlbumAdditionalContentApiError('File is too large', 'ru')).toContain('50');
  });

  it('maps authentication required to dashboard copy', () => {
    const message = resolveAdditionalContentErrorMessage(
      new Error('Authentication required'),
      'en',
      null
    );
    expect(message).toContain('signed in');
  });
});
