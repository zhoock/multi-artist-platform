/**
 * Netlify Function для работы с профилем пользователя
 *
 * GET /api/user-profile?lang=ru - получить описание группы (theBand) для текущего пользователя
 * POST /api/user-profile - сохранить описание группы
 */

import type { Handler, HandlerEvent } from '@netlify/functions';
import { isCanonicalGenreCode } from '../../src/shared/constants/canonicalGenres';
import { query } from './lib/db';
import {
  getUserIdFromEvent,
  requireAuth,
  unauthorizedFromAuthHeader,
  getAuthorizationHeaderFromEvent,
} from './lib/api-helpers';
import { classifyAuthorizationHeader } from './lib/jwt';
import { assertArtistVisibleToViewer } from './lib/artist-publication';
import {
  HeaderImagesValidationError,
  normalizeHeaderImagesForRead,
  normalizeHeaderImagesForSave,
  normalizeMobileHeaderImageForRead,
  normalizeMobileHeaderImageForSave,
} from './lib/header-images';
import {
  PublicArtistResolverError,
  fetchPublicArtistProfileBySlug,
} from './lib/public-artist-resolver';
import {
  normalizeBandParagraphs,
  resolveTheBandForLang,
  syncTheBandOnSave,
} from '../../src/shared/lib/theBand';
import { reconcileProfileAvatarPathForUser } from './lib/profile-avatar-path';
import {
  mergeSocialLinksJsonForSave,
  parseManagerEmailFromSocialLinks,
} from '../../src/shared/lib/managerContactsFromSocialLinks';
import { parseTelegramFromSocialLinks } from '../../src/shared/lib/parseTelegramFromSocialLinks';

type SocialPlatform = 'instagram' | 'facebook' | 'youtube' | 'vk';

const SOCIAL_PLATFORMS: SocialPlatform[] = ['instagram', 'facebook', 'youtube', 'vk'];

type SocialLinks = Partial<Record<SocialPlatform, string>>;

function parseSocialLinks(value: unknown): SocialLinks {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  const parsed: SocialLinks = {};
  for (const platform of SOCIAL_PLATFORMS) {
    const url = (value as Record<string, unknown>)[platform];
    if (typeof url === 'string' && url.trim()) {
      parsed[platform] = url.trim();
    }
  }
  return parsed;
}

function normalizeSocialLinksForSave(value: unknown): SocialLinks | null {
  if (value === undefined) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  const normalized: SocialLinks = {};
  for (const platform of SOCIAL_PLATFORMS) {
    const url = (value as Record<string, unknown>)[platform];
    if (typeof url !== 'string') continue;
    const trimmed = url.trim();
    if (trimmed) {
      normalized[platform] = trimmed;
    }
  }
  return normalized;
}

interface UserProfileRow {
  id: string;
  name?: string | null;
  public_slug?: string | null;
  the_band: any; // JSONB
  header_images?: any; // JSONB
  mobile_header_image?: string | null;
  social_links?: any; // JSONB
  site_name?: string | null;
  genre_code?: string | null;
  profile_avatar_path?: string | null;
}

interface GetUserProfileResponse {
  success: boolean;
  data?: {
    name?: string | null;
    publicSlug?: string | null;
    theBand: string[];
    headerImages?: string[];
    mobileHeaderImage?: string | null;
    siteName?: string | null;
    /** Canonical genre for catalog / clustering (`users.genre_code`). */
    genreCode?: string;
    socialLinks?: SocialLinks;
    /** Optional Telegram manager contact URL (`social_links.telegram`). */
    managerTelegramUrl?: string | null;
    /** Optional manager email (`social_links.managerEmail`). */
    managerEmail?: string | null;
    /** Canonical Storage path for account Profile Avatar (`users/.../profile/...-128.webp`). */
    profileAvatarPath?: string | null;
  };
  error?: string;
}

interface SaveUserProfileRequest {
  theBandRu?: string[];
  theBandEn?: string[];
  headerImages?: string[];
  mobileHeaderImage?: string | null;
  siteName?: string;
  publicSlug?: string;
  genreCode?: string;
  socialLinks?: SocialLinks & {
    managerEmail?: string;
    telegram?: string;
  };
}

interface SaveUserProfileResponse {
  success: boolean;
  message?: string;
  error?: string;
}

export const handler: Handler = async (
  event: HandlerEvent
): Promise<{ statusCode: number; headers: Record<string, string>; body: string }> => {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Content-Type': 'application/json',
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers, body: '' };
  }

  try {
    // Для GET запросов используется getUserIdFromEvent (для админки)
    // Для POST требуется авторизация (пользователь может обновлять свой профиль)
    const userId = event.httpMethod === 'GET' ? getUserIdFromEvent(event) : requireAuth(event);

    if (event.httpMethod === 'GET') {
      let targetUserId = userId;
      const artistSlug = event.queryStringParameters?.artist?.trim();
      let prefetchedPublicArtist: UserProfileRow | null = null;

      // Публичный режим: нужен artist. Если artist нет, но есть JWT — профиль текущего пользователя (админка).
      if (artistSlug) {
        try {
          prefetchedPublicArtist = await fetchPublicArtistProfileBySlug(artistSlug);
          targetUserId = prefetchedPublicArtist.id;
        } catch (error) {
          if (error instanceof PublicArtistResolverError) {
            return {
              statusCode: error.statusCode,
              headers,
              body: JSON.stringify({
                success: false,
                error: error.message,
                ...(error.code ? { code: error.code } : {}),
              } as GetUserProfileResponse),
            };
          }
          throw error;
        }

        const viewerUserId = getUserIdFromEvent(event);
        try {
          await assertArtistVisibleToViewer(targetUserId, viewerUserId, {
            profileContentFields: {
              header_images: prefetchedPublicArtist.header_images,
              the_band: prefetchedPublicArtist.the_band,
              social_links: prefetchedPublicArtist.social_links,
            },
          });
        } catch (error) {
          if (error instanceof PublicArtistResolverError) {
            return {
              statusCode: error.statusCode,
              headers,
              body: JSON.stringify({
                success: false,
                error: error.message,
                ...(error.code ? { code: error.code } : {}),
              } as GetUserProfileResponse),
            };
          }
          throw error;
        }
      } else if (!targetUserId) {
        const verdict = classifyAuthorizationHeader(getAuthorizationHeaderFromEvent(event));
        if (verdict.kind === 'expired' || verdict.kind === 'invalid') {
          return unauthorizedFromAuthHeader(event);
        }
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({
            success: false,
            error: 'Missing required query parameter: artist',
          } as GetUserProfileResponse),
        };
      }

      let user: UserProfileRow;
      if (prefetchedPublicArtist) {
        user = prefetchedPublicArtist;
      } else {
        const result = await query<UserProfileRow>(
          `SELECT id, name, public_slug, the_band, header_images, mobile_header_image, social_links, site_name, genre_code, profile_avatar_path
           FROM users WHERE id = $1 AND is_active = true`,
          [targetUserId],
          0
        );

        if (!result || result.rows.length === 0) {
          return {
            statusCode: 404,
            headers,
            body: JSON.stringify({
              success: false,
              error: 'User not found',
            } as GetUserProfileResponse),
          };
        }

        user = result.rows[0];
      }

      // Получаем язык из query параметров (по умолчанию 'ru')
      const lang = (event.queryStringParameters?.lang || 'ru').toLowerCase();
      const validLang = lang === 'en' ? 'en' : 'ru';
      const noBandFallback = event.queryStringParameters?.noBandFallback === '1';

      // Текущий язык; если пуст — fallback на другой (единое описание до явного перевода).
      const theBand = resolveTheBandForLang(user.the_band, validLang, {
        fallbackToOtherLang: !noBandFallback,
      });

      const headerImages = normalizeHeaderImagesForRead(user.header_images);
      const mobileHeaderImage = normalizeMobileHeaderImageForRead(user.mobile_header_image);
      const profileName = (user as any).name || null;
      const siteName = (user as any).site_name || profileName || null;
      const publicSlug = (user as any).public_slug || null;
      const rawGenre = (user as UserProfileRow).genre_code;
      const genreCode =
        typeof rawGenre === 'string' && rawGenre.trim() ? rawGenre.trim().toLowerCase() : 'other';
      const socialLinks = parseSocialLinks(user.social_links);
      const managerTelegramUrl = parseTelegramFromSocialLinks(user.social_links);
      const managerEmail = parseManagerEmailFromSocialLinks(user.social_links);

      const viewerUserId = getUserIdFromEvent(event);
      const isOwnProfile = Boolean(viewerUserId) && viewerUserId === (user.id ?? targetUserId);

      let profileAvatarPath: string | null =
        typeof user.profile_avatar_path === 'string' && user.profile_avatar_path.trim()
          ? user.profile_avatar_path.trim()
          : null;

      if (isOwnProfile && !profileAvatarPath) {
        profileAvatarPath = await reconcileProfileAvatarPathForUser(targetUserId);
      }

      const responseData: GetUserProfileResponse['data'] = {
        name: profileName,
        publicSlug,
        theBand,
        headerImages,
        mobileHeaderImage,
        siteName,
        genreCode,
        socialLinks,
        managerTelegramUrl,
        managerEmail,
      };

      if (isOwnProfile) {
        responseData.profileAvatarPath = profileAvatarPath;
      }

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          success: true,
          data: responseData,
        } as GetUserProfileResponse),
      };
    }

    if (event.httpMethod === 'POST') {
      if (!userId) {
        return unauthorizedFromAuthHeader(event);
      }

      const data: SaveUserProfileRequest = JSON.parse(event.body || '{}');

      // Формируем список полей для обновления
      const updateFields: string[] = [];
      const updateValues: unknown[] = [];
      let paramIndex = 1;

      if (data.siteName !== undefined) {
        const normalizedName = (data.siteName ?? '').trim();
        if (!normalizedName) {
          return {
            statusCode: 400,
            headers,
            body: JSON.stringify({
              success: false,
              error: 'Artist name is required',
            } as SaveUserProfileResponse),
          };
        }
        // name is source of truth; keep site_name in sync for backward compatibility
        updateFields.push(`name = $${paramIndex++}`);
        updateValues.push(normalizedName);
        updateFields.push(`site_name = $${paramIndex++}`);
        updateValues.push(normalizedName);
      }

      if (data.publicSlug !== undefined) {
        const normalizedSlug = data.publicSlug.trim().toLowerCase();
        const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

        if (!normalizedSlug) {
          return {
            statusCode: 400,
            headers,
            body: JSON.stringify({
              success: false,
              error: 'publicSlug cannot be empty',
            } as SaveUserProfileResponse),
          };
        }

        if (!slugPattern.test(normalizedSlug)) {
          return {
            statusCode: 400,
            headers,
            body: JSON.stringify({
              success: false,
              error:
                'Invalid publicSlug format. Use lowercase latin letters, numbers and hyphens only.',
            } as SaveUserProfileResponse),
          };
        }

        const slugExistsResult = await query<{ id: string }>(
          `SELECT id FROM users WHERE public_slug = $1 AND id <> $2 AND is_active = true LIMIT 1`,
          [normalizedSlug, userId],
          0
        );

        if (slugExistsResult.rows.length > 0) {
          return {
            statusCode: 409,
            headers,
            body: JSON.stringify({
              success: false,
              error: 'publicSlug is already in use',
            } as SaveUserProfileResponse),
          };
        }

        updateFields.push(`public_slug = $${paramIndex++}`);
        updateValues.push(normalizedSlug);
      }

      if (data.genreCode !== undefined) {
        const normalizedGenreCode = data.genreCode.trim().toLowerCase() || 'other';

        // Тот же набор, что GENRE_OPTIONS / таблица genres (см. canonicalGenres.ts и миграцию 030).
        if (!isCanonicalGenreCode(normalizedGenreCode)) {
          return {
            statusCode: 400,
            headers,
            body: JSON.stringify({
              success: false,
              error: 'Invalid genreCode',
            } as SaveUserProfileResponse),
          };
        }

        updateFields.push(`genre_code = $${paramIndex++}`);
        updateValues.push(normalizedGenreCode);
      }

      if (data.theBandRu !== undefined || data.theBandEn !== undefined) {
        let currentBandObj: { ru?: string[]; en?: string[] } = {};

        try {
          const currentResult = await query<{ the_band: unknown }>(
            `SELECT the_band FROM users WHERE id = $1 AND is_active = true`,
            [userId],
            0
          );

          if (currentResult.rows.length > 0 && currentResult.rows[0].the_band) {
            const currentBand = currentResult.rows[0].the_band;
            if (
              typeof currentBand === 'object' &&
              currentBand !== null &&
              !Array.isArray(currentBand)
            ) {
              const bandObj = currentBand as { ru?: string[]; en?: string[] };
              currentBandObj = {
                ru: bandObj.ru || [],
                en: bandObj.en || [],
              };
            }
          }
        } catch (error) {
          console.warn('⚠️ Ошибка загрузки текущих данных the_band:', error);
        }

        const ruWasUpdated = data.theBandRu !== undefined;
        const enWasUpdated = data.theBandEn !== undefined;

        if (data.theBandRu !== undefined) {
          if (!Array.isArray(data.theBandRu)) {
            return {
              statusCode: 400,
              headers,
              body: JSON.stringify({
                success: false,
                error: 'Invalid request data. theBandRu must be an array of strings',
              } as SaveUserProfileResponse),
            };
          }
          currentBandObj.ru = normalizeBandParagraphs(data.theBandRu);
        }

        if (data.theBandEn !== undefined) {
          if (!Array.isArray(data.theBandEn)) {
            return {
              statusCode: 400,
              headers,
              body: JSON.stringify({
                success: false,
                error: 'Invalid request data. theBandEn must be an array of strings',
              } as SaveUserProfileResponse),
            };
          }
          currentBandObj.en = normalizeBandParagraphs(data.theBandEn);
        }

        const syncedBandObj = syncTheBandOnSave({
          bandObj: {
            ru: currentBandObj.ru ?? [],
            en: currentBandObj.en ?? [],
          },
          ruWasUpdated,
          enWasUpdated,
        });
        currentBandObj.ru = syncedBandObj.ru;
        currentBandObj.en = syncedBandObj.en;

        updateFields.push(`the_band = $${paramIndex++}::jsonb`);
        updateValues.push(JSON.stringify(currentBandObj));
      }

      if (data.headerImages !== undefined) {
        let headerImages: string[];
        try {
          headerImages = normalizeHeaderImagesForSave(data.headerImages, userId);
        } catch (error) {
          if (error instanceof HeaderImagesValidationError) {
            return {
              statusCode: error.statusCode,
              headers,
              body: JSON.stringify({
                success: false,
                error: error.message,
              } as SaveUserProfileResponse),
            };
          }
          throw error;
        }

        updateFields.push(`header_images = $${paramIndex++}::jsonb`);
        updateValues.push(JSON.stringify(headerImages));
      }

      if (data.mobileHeaderImage !== undefined) {
        let mobileHeaderImage: string | null;
        try {
          mobileHeaderImage = normalizeMobileHeaderImageForSave(data.mobileHeaderImage, userId);
        } catch (error) {
          if (error instanceof HeaderImagesValidationError) {
            return {
              statusCode: error.statusCode,
              headers,
              body: JSON.stringify({
                success: false,
                error: error.message,
              } as SaveUserProfileResponse),
            };
          }
          throw error;
        }

        updateFields.push(`mobile_header_image = $${paramIndex++}`);
        updateValues.push(mobileHeaderImage);
      }

      if (data.socialLinks !== undefined) {
        let existingSocialLinks: unknown = null;

        try {
          const currentResult = await query<{ social_links: unknown }>(
            `SELECT social_links FROM users WHERE id = $1 AND is_active = true`,
            [userId],
            0
          );

          if (currentResult.rows.length > 0) {
            existingSocialLinks = currentResult.rows[0].social_links;
          }
        } catch (error) {
          console.warn('⚠️ Ошибка загрузки текущих social_links:', error);
        }

        const mergedSocialLinks = mergeSocialLinksJsonForSave(
          existingSocialLinks,
          data.socialLinks
        );
        updateFields.push(`social_links = $${paramIndex++}::jsonb`);
        updateValues.push(JSON.stringify(mergedSocialLinks));
      }

      if (updateFields.length === 0) {
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({
            success: false,
            error: 'No fields to update',
          } as SaveUserProfileResponse),
        };
      }

      updateFields.push(`updated_at = NOW()`);
      updateValues.push(userId);

      await query(
        `UPDATE users 
         SET ${updateFields.join(', ')}
         WHERE id = $${paramIndex} AND is_active = true`,
        updateValues,
        0
      );

      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({
          success: true,
          message: 'User profile updated successfully',
        } as SaveUserProfileResponse),
      };
    }

    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ success: false, error: 'Method not allowed' }),
    };
  } catch (error) {
    console.error('❌ Error in user-profile function:', error);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      }),
    };
  }
};
