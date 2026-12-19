import JSZip from 'jszip';
import {
  ALBUM_ADDITIONAL_CONTENT_MAX_BYTES,
  isAlbumAdditionalContentZipImageFileName,
} from '../../../../src/shared/lib/albums/albumAdditionalContent';
import {
  AlbumAdditionalContentZipError,
  auditAlbumAdditionalContentZipBuffer,
  bufferHasZipSignature,
} from '../album-additional-content-zip';

async function buildZip(entries: Record<string, string | Buffer>): Promise<Buffer> {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(entries)) {
    zip.file(path, content);
  }
  return Buffer.from(await zip.generateAsync({ type: 'uint8array', compression: 'STORE' }));
}

describe('album additional content ZIP audit', () => {
  it('accepts a small archive with images', async () => {
    const buf = await buildZip({
      'photos/a.jpg': 'jpeg-bytes',
      'photos/b.PNG': 'png-bytes',
      'notes.txt': 'ignore',
    });
    const result = auditAlbumAdditionalContentZipBuffer(buf);
    expect(result.photoCount).toBe(2);
    expect(result.actualSizeBytes).toBe(buf.length);
    expect(result.actualSizeBytes).toBeLessThan(ALBUM_ADDITIONAL_CONTENT_MAX_BYTES);
  });

  it('accepts archives up to the 50 MiB byte limit', async () => {
    const buf = await buildZip({ 'large.jpg': Buffer.alloc(1024 * 512, 1) });
    expect(buf.length).toBeLessThanOrEqual(ALBUM_ADDITIONAL_CONTENT_MAX_BYTES);
    expect(() => auditAlbumAdditionalContentZipBuffer(buf)).not.toThrow();
  });

  it('rejects buffers larger than 50 MiB', async () => {
    const buf = Buffer.alloc(ALBUM_ADDITIONAL_CONTENT_MAX_BYTES + 1);
    buf.writeUInt32LE(0x04034b50, 0);
    expect(() => auditAlbumAdditionalContentZipBuffer(buf)).toThrow(AlbumAdditionalContentZipError);
  });

  it('rejects non-zip content with .zip-like size claim', async () => {
    const buf = Buffer.from('not a zip file', 'utf8');
    expect(bufferHasZipSignature(buf)).toBe(false);
    expect(() => auditAlbumAdditionalContentZipBuffer(buf)).toThrow(/Invalid or corrupted ZIP/);
  });

  it('rejects unsafe paths (zip slip)', async () => {
    const buf = await buildZip({ '../evil.jpg': 'x' });
    expect(() => auditAlbumAdditionalContentZipBuffer(buf)).toThrow(/unsafe paths/i);
  });

  it('rejects corrupted central directory', async () => {
    const buf = await buildZip({ 'a.jpg': 'x' });
    buf[buf.length - 5] ^= 0xff;
    expect(() => auditAlbumAdditionalContentZipBuffer(buf)).toThrow(/Invalid or corrupted ZIP/);
  });

  it('counts HEIC/WebP/GIF formats', () => {
    expect(isAlbumAdditionalContentZipImageFileName('x.heic')).toBe(true);
    expect(isAlbumAdditionalContentZipImageFileName('x.webp')).toBe(true);
    expect(isAlbumAdditionalContentZipImageFileName('x.gif')).toBe(true);
    expect(isAlbumAdditionalContentZipImageFileName('x.bmp')).toBe(false);
  });

  it('returns null photoCount when archive has no images', async () => {
    const buf = await buildZip({ 'readme.txt': 'hello' });
    expect(auditAlbumAdditionalContentZipBuffer(buf).photoCount).toBeNull();
  });
});
