import type { IInterface } from '@models';
import { resolveTrackUploadErrorCopy } from '@shared/lib/tracks/trackUploadErrorMessages';
import { ALBUM_ADDITIONAL_CONTENT_MAX_BYTES } from './albumAdditionalContent';
import type { SupportedLang } from '@shared/model/lang';

const MAX_MB = Math.round(ALBUM_ADDITIONAL_CONTENT_MAX_BYTES / (1024 * 1024));

export function albumAdditionalContentFileTooLargeMessage(lang: SupportedLang): string {
  return lang === 'ru'
    ? `Файл слишком большой. Максимальный размер архива — ${MAX_MB} МБ.`
    : `File is too large. Maximum archive size is ${MAX_MB} MB.`;
}

export function albumAdditionalContentInvalidZipMessage(lang: SupportedLang): string {
  return lang === 'ru'
    ? 'Некорректный или повреждённый ZIP-архив.'
    : 'Invalid or corrupted ZIP archive.';
}

export function albumAdditionalContentUnsupportedFileMessage(lang: SupportedLang): string {
  return lang === 'ru' ? 'Можно загружать только ZIP-архивы.' : 'Only ZIP archives are supported.';
}

function isAuthRelatedMessage(normalized: string): boolean {
  return (
    normalized.includes('authentication required') ||
    normalized.includes('not authenticated') ||
    normalized.includes('you are not signed in') ||
    normalized.includes('not authorized') ||
    normalized.includes('unauthorized') ||
    normalized.includes('forbidden')
  );
}

export function resolveAdditionalContentErrorMessage(
  error: unknown,
  lang: SupportedLang,
  ui?: IInterface | null
): string {
  const trackCopy = resolveTrackUploadErrorCopy(lang, ui);
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : trackCopy.unknownError;
  const normalized = raw.trim().toLowerCase();

  if (isAuthRelatedMessage(normalized)) {
    return trackCopy.notAuthenticated;
  }

  if (normalized.includes('too large') || normalized.includes('file is too large')) {
    return albumAdditionalContentFileTooLargeMessage(lang);
  }

  if (
    normalized.includes('only zip') ||
    normalized.includes('zip archives are supported') ||
    normalized.includes('можно загружать только zip')
  ) {
    return albumAdditionalContentUnsupportedFileMessage(lang);
  }

  if (
    normalized.includes('invalid') &&
    (normalized.includes('zip') || normalized.includes('archive') || normalized.includes('corrupt'))
  ) {
    return albumAdditionalContentInvalidZipMessage(lang);
  }

  if (
    normalized.includes('failed to upload file') ||
    normalized.includes('failed to prepare upload') ||
    normalized.includes('failed to save archive') ||
    normalized.includes('storage')
  ) {
    return mapAlbumAdditionalContentApiError(raw, lang);
  }

  if (normalized.includes('another archive commit is already in progress')) {
    return lang === 'ru'
      ? 'Другая операция с архивом уже выполняется. Подождите и попробуйте снова.'
      : 'Another archive operation is in progress. Please wait and try again.';
  }

  const mapped = mapAlbumAdditionalContentApiError(raw, lang);
  return mapped || trackCopy.unknownError;
}

export function mapAlbumAdditionalContentApiError(message: string, lang: SupportedLang): string {
  const normalized = message.trim().toLowerCase();
  if (normalized.includes('too large')) {
    return albumAdditionalContentFileTooLargeMessage(lang);
  }
  if (
    normalized.includes('invalid') &&
    (normalized.includes('zip') || normalized.includes('archive') || normalized.includes('corrupt'))
  ) {
    return albumAdditionalContentInvalidZipMessage(lang);
  }
  if (
    normalized.includes('unsafe') ||
    normalized.includes('zip archive is not safe') ||
    normalized.includes('too many files')
  ) {
    return lang === 'ru'
      ? 'Архив не прошёл проверку безопасности.'
      : 'The archive failed security validation.';
  }
  return message;
}
