/**
 * Safe ZIP validation for album additional content (no extraction to disk).
 */

import {
  ALBUM_ADDITIONAL_CONTENT_MAX_BYTES,
  isAlbumAdditionalContentZipImageFileName,
} from '../../../src/shared/lib/albums/albumAdditionalContent';

const EOCD_SIGNATURE = 0x06054b50;
const CD_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

/** Maximum number of file entries inside one archive. */
export const ALBUM_ADDITIONAL_CONTENT_MAX_ZIP_ENTRIES = 5_000;

/** Sum of declared uncompressed sizes (zip bomb guard). */
export const ALBUM_ADDITIONAL_CONTENT_MAX_UNCOMPRESSED_BYTES = 250 * 1024 * 1024;

/** Reject a single entry whose declared uncompressed size exceeds this. */
export const ALBUM_ADDITIONAL_CONTENT_MAX_ENTRY_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;

/** Max declared compression ratio (uncompressed / compressed) for stored/deflate entries. */
export const ALBUM_ADDITIONAL_CONTENT_MAX_COMPRESSION_RATIO = 80;

export class AlbumAdditionalContentZipError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'AlbumAdditionalContentZipError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export type AlbumAdditionalContentZipAuditResult = {
  actualSizeBytes: number;
  photoCount: number | null;
  entryCount: number;
};

function readUInt64LE(buf: Buffer, offset: number): bigint {
  const lo = buf.readUInt32LE(offset);
  const hi = buf.readUInt32LE(offset + 4);
  return (BigInt(hi) << 32n) | BigInt(lo);
}

export function bufferHasZipSignature(buf: Buffer): boolean {
  if (buf.length < 4) return false;
  const sig = buf.readUInt32LE(0);
  if (sig === LOCAL_SIGNATURE || sig === EOCD_SIGNATURE) return true;
  return findEocdOffset(buf) >= 0;
}

function findEocdOffset(buf: Buffer): number {
  const maxComment = 0xffff;
  const start = Math.max(0, buf.length - (22 + maxComment));
  for (let i = buf.length - 22; i >= start; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIGNATURE) {
      return i;
    }
  }
  return -1;
}

function isUnsafeZipEntryPath(fileName: string): boolean {
  const raw = fileName.replace(/\\/g, '/');
  if (!raw || raw.length > 4096) return true;
  if (raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) return true;
  const segments = raw.split('/');
  for (const seg of segments) {
    if (seg === '..') return true;
  }
  return false;
}

function parseZip64Sizes(
  extra: Buffer,
  needs: { uncompressed: boolean; compressed: boolean },
  sizes: { compressed: bigint; uncompressed: bigint }
): { compressed: bigint; uncompressed: bigint } {
  let offset = 0;
  while (offset + 4 <= extra.length) {
    const headerId = extra.readUInt16LE(offset);
    const dataSize = extra.readUInt16LE(offset + 2);
    offset += 4;
    const dataEnd = offset + dataSize;
    if (dataEnd > extra.length) break;

    if (headerId === 0x0001) {
      let pos = offset;
      let uncompressed = sizes.uncompressed;
      let compressed = sizes.compressed;
      if (needs.uncompressed) {
        if (pos + 8 > dataEnd) {
          throw new AlbumAdditionalContentZipError(
            400,
            'INVALID_ZIP',
            'Invalid or corrupted ZIP archive'
          );
        }
        uncompressed = readUInt64LE(extra, pos);
        pos += 8;
      }
      if (needs.compressed) {
        if (pos + 8 > dataEnd) {
          throw new AlbumAdditionalContentZipError(
            400,
            'INVALID_ZIP',
            'Invalid or corrupted ZIP archive'
          );
        }
        compressed = readUInt64LE(extra, pos);
      }
      return { compressed, uncompressed };
    }

    offset = dataEnd;
  }

  throw new AlbumAdditionalContentZipError(
    400,
    'ZIP64_UNSUPPORTED',
    'Unsupported ZIP archive format'
  );
}

/**
 * Audits a ZIP buffer: magic bytes, structure, zip-slip, zip bombs, image count.
 */
export function auditAlbumAdditionalContentZipBuffer(
  buf: Buffer
): AlbumAdditionalContentZipAuditResult {
  if (buf.length > ALBUM_ADDITIONAL_CONTENT_MAX_BYTES) {
    throw new AlbumAdditionalContentZipError(400, 'FILE_TOO_LARGE', 'File is too large');
  }
  if (buf.length < 22) {
    throw new AlbumAdditionalContentZipError(
      400,
      'INVALID_ZIP',
      'Invalid or corrupted ZIP archive'
    );
  }
  if (!bufferHasZipSignature(buf)) {
    throw new AlbumAdditionalContentZipError(
      400,
      'INVALID_ZIP',
      'Invalid or corrupted ZIP archive'
    );
  }

  const eocdOffset = findEocdOffset(buf);
  if (eocdOffset < 0) {
    throw new AlbumAdditionalContentZipError(
      400,
      'INVALID_ZIP',
      'Invalid or corrupted ZIP archive'
    );
  }

  const totalEntriesOnDisk = buf.readUInt16LE(eocdOffset + 8);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (
    totalEntries === 0xffff ||
    totalEntriesOnDisk === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    throw new AlbumAdditionalContentZipError(
      400,
      'ZIP64_UNSUPPORTED',
      'Unsupported ZIP archive format'
    );
  }

  if (totalEntries > ALBUM_ADDITIONAL_CONTENT_MAX_ZIP_ENTRIES) {
    throw new AlbumAdditionalContentZipError(
      400,
      'TOO_MANY_ENTRIES',
      'ZIP archive contains too many files'
    );
  }

  if (cdOffset + cdSize > buf.length) {
    throw new AlbumAdditionalContentZipError(
      400,
      'INVALID_ZIP',
      'Invalid or corrupted ZIP archive'
    );
  }

  let photoCount = 0;
  let fileEntryCount = 0;
  let cdRecordCount = 0;
  let uncompressedSum = 0n;
  let offset = cdOffset;
  const cdEnd = cdOffset + cdSize;

  while (offset < cdEnd && cdRecordCount < totalEntries) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== CD_SIGNATURE) {
      throw new AlbumAdditionalContentZipError(
        400,
        'INVALID_ZIP',
        'Invalid or corrupted ZIP archive'
      );
    }

    const compressionMethod = buf.readUInt16LE(offset + 10);
    let compressedSize = BigInt(buf.readUInt32LE(offset + 20));
    let uncompressedSize = BigInt(buf.readUInt32LE(offset + 24));
    const fileNameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const externalAttr = buf.readUInt32LE(offset + 38);
    const nameStart = offset + 46;
    const nameEnd = nameStart + fileNameLen;
    if (nameEnd > buf.length) {
      throw new AlbumAdditionalContentZipError(
        400,
        'INVALID_ZIP',
        'Invalid or corrupted ZIP archive'
      );
    }

    const fileName = buf.subarray(nameStart, nameEnd).toString('utf8');
    const extraStart = nameEnd;
    const extraEnd = extraStart + extraLen;
    if (extraEnd > buf.length) {
      throw new AlbumAdditionalContentZipError(
        400,
        'INVALID_ZIP',
        'Invalid or corrupted ZIP archive'
      );
    }

    if (compressedSize === 0xffffffffn || uncompressedSize === 0xffffffffn) {
      const parsed = parseZip64Sizes(
        buf.subarray(extraStart, extraEnd),
        {
          uncompressed: uncompressedSize === 0xffffffffn,
          compressed: compressedSize === 0xffffffffn,
        },
        { compressed: compressedSize, uncompressed: uncompressedSize }
      );
      compressedSize = parsed.compressed;
      uncompressedSize = parsed.uncompressed;
    }

    cdRecordCount += 1;

    const isDirectory = fileName.endsWith('/') || (externalAttr & 0x10) === 0x10;

    if (!isDirectory) {
      fileEntryCount += 1;
      if (isUnsafeZipEntryPath(fileName)) {
        throw new AlbumAdditionalContentZipError(
          400,
          'UNSAFE_PATH',
          'ZIP archive contains unsafe paths'
        );
      }

      if (uncompressedSize > BigInt(ALBUM_ADDITIONAL_CONTENT_MAX_ENTRY_UNCOMPRESSED_BYTES)) {
        throw new AlbumAdditionalContentZipError(
          400,
          'ZIP_BOMB',
          'ZIP archive is not safe to process'
        );
      }

      uncompressedSum += uncompressedSize;
      if (uncompressedSum > BigInt(ALBUM_ADDITIONAL_CONTENT_MAX_UNCOMPRESSED_BYTES)) {
        throw new AlbumAdditionalContentZipError(
          400,
          'ZIP_BOMB',
          'ZIP archive is not safe to process'
        );
      }

      if (compressedSize > 0n) {
        const ratio = Number(uncompressedSize) / Number(compressedSize);
        if (ratio > ALBUM_ADDITIONAL_CONTENT_MAX_COMPRESSION_RATIO) {
          throw new AlbumAdditionalContentZipError(
            400,
            'ZIP_BOMB',
            'ZIP archive is not safe to process'
          );
        }
      } else if (uncompressedSize > BigInt(ALBUM_ADDITIONAL_CONTENT_MAX_BYTES)) {
        throw new AlbumAdditionalContentZipError(
          400,
          'ZIP_BOMB',
          'ZIP archive is not safe to process'
        );
      }

      if (compressionMethod !== 0 && compressionMethod !== 8) {
        throw new AlbumAdditionalContentZipError(
          400,
          'UNSUPPORTED_COMPRESSION',
          'Unsupported compression in ZIP'
        );
      }

      const baseName = fileName.replace(/\\/g, '/').split('/').pop() ?? fileName;
      if (!baseName.startsWith('.') && isAlbumAdditionalContentZipImageFileName(baseName)) {
        photoCount += 1;
      }
    }

    offset = extraEnd + commentLen;
  }

  if (cdRecordCount !== totalEntries) {
    throw new AlbumAdditionalContentZipError(
      400,
      'INVALID_ZIP',
      'Invalid or corrupted ZIP archive'
    );
  }

  return {
    actualSizeBytes: buf.length,
    photoCount: photoCount > 0 ? photoCount : null,
    entryCount: fileEntryCount,
  };
}
