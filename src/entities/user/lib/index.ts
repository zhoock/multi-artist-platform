/**
 * Утилиты для работы с профилем пользователя и данными текущего пользователя
 */
import { buildApiUrl } from '@shared/lib/artistQuery';
import { fetchWithAuthSession } from '@shared/lib/authFetch';
import { fetchPublicArtistUserProfile } from '@shared/lib/publicArtistUserProfile';
import { parseSocialLinksFromApi, type SocialLinks } from '@shared/constants/socialLinks';
import { desktopHeaderImagesFromStored } from '@shared/lib/headerImagesProfile';

export interface UserProfile {
  theBand: string[];
  headerImages?: string[];
}

export interface UserProfileResponse {
  success: boolean;
  data?: {
    theBand: string[];
    headerImages?: string[];
    mobileHeaderImage?: string | null;
    socialLinks?: SocialLinks;
    profileAvatarPath?: string | null;
  } | null;
  error?: string;
}

interface UserProfileLoadOptions {
  includeArtist?: boolean;
  useAuth?: boolean;
  /** Не подставлять описание другого языка (для редактирования в админке). */
  noBandFallback?: boolean;
  /** Публичный slug; если не задан, берётся из Redux `currentArtist` на клиенте. */
  artistSlugOverride?: string | null;
  lang?: string;
}

async function resolvePublicArtistSlugForProfile(
  options: UserProfileLoadOptions
): Promise<string | null> {
  const direct = options.artistSlugOverride?.trim();
  if (direct) return direct;
  const includeArtist = options.includeArtist ?? true;
  const useAuth = options.useAuth ?? false;
  if (!includeArtist || useAuth) return null;
  try {
    const { getStore } = await import('@shared/model/appStore');
    const { selectPublicArtistSlug } = await import('@shared/model/currentArtist');
    return selectPublicArtistSlug(getStore().getState());
  } catch {
    return null;
  }
}

/**
 * Загружает описание группы (theBand) из БД для текущего пользователя
 */
export async function loadTheBandFromDatabase(
  lang: string,
  options: UserProfileLoadOptions = {}
): Promise<string[] | null> {
  try {
    const includeArtist = options.includeArtist ?? true;
    const useAuth = options.useAuth ?? false;
    const slug = await resolvePublicArtistSlugForProfile(options);
    if (includeArtist && !useAuth && !slug?.trim()) {
      return null;
    }

    if (!useAuth && includeArtist && slug?.trim()) {
      const profile = await fetchPublicArtistUserProfile(slug, {
        lang,
        noBandFallback: options.noBandFallback,
      });
      if (!profile) return null;
      const paragraphs = profile.theBand.filter(
        (paragraph) => typeof paragraph === 'string' && paragraph.trim().length > 0
      );
      return paragraphs.length > 0 ? paragraphs : null;
    }

    let authHeader = {};
    if (useAuth) {
      const { getAuthHeader } = await import('@shared/lib/auth');
      authHeader = getAuthHeader();
    }

    const response = await fetchWithAuthSession(
      buildApiUrl(
        '/api/user-profile',
        {
          lang,
          noBandFallback: options.noBandFallback ? '1' : undefined,
        },
        { includeArtist, artistSlugOverride: slug }
      ),
      {
        cache: 'no-cache',
        headers: {
          'Cache-Control': 'no-cache',
          ...authHeader,
        },
      }
    );

    if (!response.ok) {
      if (response.status === 404) {
        return null;
      }
      return null;
    }

    const contentType = response.headers.get('content-type');
    if (!contentType || !contentType.includes('application/json')) {
      return null;
    }

    const result: UserProfileResponse = await response.json();

    if (result.success && result.data && Array.isArray(result.data.theBand)) {
      const paragraphs = result.data.theBand.filter(
        (paragraph) => typeof paragraph === 'string' && paragraph.trim().length > 0
      );
      return paragraphs.length > 0 ? paragraphs : null;
    }

    return null;
  } catch (error) {
    if (process.env.NODE_ENV === 'development') {
      console.warn('⚠️ Ошибка загрузки theBand из БД:', error);
    }
    return null;
  }
}

/**
 * Загружает изображения для шапки (header images) из БД для текущего пользователя.
 *
 * Returns the values as stored (`users/<uid>/hero/<file>` for anything saved after the save-layer
 * normalization) — never origin-prefixed. Callers that render must convert to a browser URL.
 */
export async function loadHeaderImagesFromDatabase(
  useAuth: boolean = false,
  options: UserProfileLoadOptions = {}
): Promise<string[]> {
  try {
    const includeArtist = options.includeArtist ?? true;
    const slug = await resolvePublicArtistSlugForProfile(options);
    if (includeArtist && !useAuth && !slug?.trim()) {
      return [];
    }

    if (!useAuth && includeArtist && slug?.trim()) {
      const profile = await fetchPublicArtistUserProfile(slug, { lang: options.lang });
      return profile?.headerImages ?? [];
    }

    let authHeader = {};
    if (useAuth) {
      const { getAuthHeader } = await import('@shared/lib/auth');
      authHeader = getAuthHeader();
    }

    const response = await fetchWithAuthSession(
      buildApiUrl('/api/user-profile', {}, { includeArtist, artistSlugOverride: slug }),
      {
        cache: 'no-cache',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
          Expires: '0',
          ...authHeader,
        },
      }
    );

    if (!response.ok) {
      console.warn('⚠️ [loadHeaderImagesFromDatabase] Запрос не успешен:', response.status);
      return [];
    }

    const contentType = response.headers.get('content-type');
    if (!contentType || !contentType.includes('application/json')) {
      console.warn('⚠️ [loadHeaderImagesFromDatabase] Неверный content-type:', contentType);
      return [];
    }

    const result: UserProfileResponse = await response.json();

    if (result.success && result.data) {
      const raw = result.data.headerImages ?? [];
      return desktopHeaderImagesFromStored(raw.map((value) => String(value)));
    }

    console.warn('⚠️ [loadHeaderImagesFromDatabase] Header images не найдены в ответе');
    return [];
  } catch (error) {
    console.error('❌ [loadHeaderImagesFromDatabase] Ошибка загрузки header images из БД:', error);
    return [];
  }
}

/**
 * Загружает ссылки на соцсети артиста из БД.
 */
export async function loadSocialLinksFromDatabase(
  options: UserProfileLoadOptions = {}
): Promise<SocialLinks> {
  try {
    const includeArtist = options.includeArtist ?? true;
    const useAuth = options.useAuth ?? false;
    const slug = await resolvePublicArtistSlugForProfile(options);
    if (includeArtist && !useAuth && !slug?.trim()) {
      return {};
    }

    if (!useAuth && includeArtist && slug?.trim()) {
      const profile = await fetchPublicArtistUserProfile(slug, { lang: options.lang });
      return profile?.socialLinks ?? {};
    }

    let authHeader = {};
    if (useAuth) {
      const { getAuthHeader } = await import('@shared/lib/auth');
      authHeader = getAuthHeader();
    }

    const response = await fetchWithAuthSession(
      buildApiUrl('/api/user-profile', {}, { includeArtist, artistSlugOverride: slug }),
      {
        cache: 'no-cache',
        headers: {
          'Cache-Control': 'no-cache',
          ...authHeader,
        },
      }
    );

    if (!response.ok) {
      return {};
    }

    const contentType = response.headers.get('content-type');
    if (!contentType || !contentType.includes('application/json')) {
      return {};
    }

    const result: UserProfileResponse = await response.json();
    if (result.success && result.data?.socialLinks) {
      return parseSocialLinksFromApi(result.data.socialLinks);
    }

    return {};
  } catch (error) {
    if (process.env.NODE_ENV === 'development') {
      console.warn('⚠️ Ошибка загрузки social links из БД:', error);
    }
    return {};
  }
}

/**
 * Сохраняет изображения для шапки (header images) в БД для текущего пользователя
 */
export type HeaderImagesProfileLoad = {
  desktop: string[];
  mobile: string | null;
};

export async function loadHeaderImagesProfileFromDatabase(
  useAuth: boolean = false,
  options: UserProfileLoadOptions = {}
): Promise<HeaderImagesProfileLoad> {
  try {
    const includeArtist = options.includeArtist ?? true;
    const slug = await resolvePublicArtistSlugForProfile(options);
    if (includeArtist && !useAuth && !slug?.trim()) {
      return { desktop: [], mobile: null };
    }

    if (!useAuth && includeArtist && slug?.trim()) {
      const profile = await fetchPublicArtistUserProfile(slug, { lang: options.lang });
      const desktop = desktopHeaderImagesFromStored(profile?.headerImages);
      return { desktop, mobile: null };
    }

    let authHeader = {};
    if (useAuth) {
      const { getAuthHeader } = await import('@shared/lib/auth');
      authHeader = getAuthHeader();
    }

    const response = await fetchWithAuthSession(
      buildApiUrl('/api/user-profile', {}, { includeArtist, artistSlugOverride: slug }),
      {
        cache: 'no-cache',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
          Expires: '0',
          ...authHeader,
        },
      }
    );

    if (!response.ok) {
      return { desktop: [], mobile: null };
    }

    const contentType = response.headers.get('content-type');
    if (!contentType || !contentType.includes('application/json')) {
      return { desktop: [], mobile: null };
    }

    const result: UserProfileResponse = await response.json();
    if (!result.success || !result.data) {
      return { desktop: [], mobile: null };
    }

    const desktop = desktopHeaderImagesFromStored(
      (result.data.headerImages ?? []).map((value) => String(value))
    );
    const mobileRaw = result.data.mobileHeaderImage;
    const mobile = typeof mobileRaw === 'string' && mobileRaw.trim() ? mobileRaw.trim() : null;
    return { desktop, mobile };
  } catch {
    return { desktop: [], mobile: null };
  }
}

export async function saveHeaderImagesToDatabase(
  headerImages: string[]
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    const { getAuthHeader } = await import('@shared/lib/auth');
    const authHeader = getAuthHeader();

    // Не загружаем theBand при сохранении headerImages, чтобы не перезаписывать его
    // API обработает это корректно, сохранив только headerImages
    const response = await fetchWithAuthSession('/api/user-profile', {
      method: 'POST',
      cache: 'no-cache',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache',
        ...authHeader,
      },
      body: JSON.stringify({
        headerImages,
      }),
    });

    if (!response.ok) {
      let errorMessage = `HTTP error! status: ${response.status}`;
      try {
        const contentType = response.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
          const errorData = await response.json();
          if (errorData.error || errorData.message) {
            errorMessage = errorData.error || errorData.message || errorMessage;
          }
        } else {
          const text = await response.text();
          if (text) {
            errorMessage = text.substring(0, 200);
          }
        }
      } catch (parseError) {
        console.warn('⚠️ Не удалось распарсить ответ об ошибке:', parseError);
      }
      throw new Error(errorMessage);
    }

    const contentType = response.headers.get('content-type');
    if (!contentType || !contentType.includes('application/json')) {
      throw new Error('Invalid content type: expected JSON');
    }

    const result = await response.json();
    return result;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return {
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * Загружает описание группы (theBand) для обоих языков из БД
 * Используется в админ-панели для отображения обоих версий
 */
export async function loadTheBandBilingualFromDatabase(): Promise<{
  ru: string[] | null;
  en: string[] | null;
}> {
  try {
    const [ruData, enData] = await Promise.all([
      loadTheBandFromDatabase('ru'),
      loadTheBandFromDatabase('en'),
    ]);

    return {
      ru: ruData,
      en: enData,
    };
  } catch (error) {
    if (process.env.NODE_ENV === 'development') {
      console.warn('⚠️ Ошибка загрузки bilingual theBand из БД:', error);
    }
    return { ru: null, en: null };
  }
}

/**
 * Сохраняет описание группы (theBand) в БД для текущего пользователя.
 */
export async function saveTheBandToDatabase(
  theBand: string[] | { ru: string[]; en: string[] },
  lang?: 'ru' | 'en'
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    const { getAuthHeader } = await import('@shared/lib/auth');
    const authHeader = getAuthHeader();

    let requestBody: { theBandRu?: string[]; theBandEn?: string[] };

    if (Array.isArray(theBand)) {
      if (!lang) {
        throw new Error('lang is required when saving a single-language theBand array');
      }
      requestBody = lang === 'ru' ? { theBandRu: theBand } : { theBandEn: theBand };
    } else {
      requestBody = {
        theBandRu: theBand.ru,
        theBandEn: theBand.en,
      };
    }

    const response = await fetchWithAuthSession('/api/user-profile', {
      method: 'POST',
      cache: 'no-cache',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache',
        ...authHeader,
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      let errorMessage = `HTTP error! status: ${response.status}`;
      try {
        const contentType = response.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
          const errorData = await response.json();
          if (errorData.error || errorData.message) {
            errorMessage = errorData.error || errorData.message || errorMessage;
          }
        } else {
          const text = await response.text();
          if (text) {
            errorMessage = text.substring(0, 200);
          }
        }
      } catch (parseError) {
        console.warn('⚠️ Не удалось распарсить ответ об ошибке:', parseError);
      }
      throw new Error(errorMessage);
    }

    const contentType = response.headers.get('content-type');
    if (!contentType || !contentType.includes('application/json')) {
      throw new Error('Invalid content type: expected JSON');
    }

    const result = await response.json();
    return result;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return {
      success: false,
      error: errorMessage,
    };
  }
}
