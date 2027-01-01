import { Lock, Play } from 'lucide-react';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import {
  ALBUM_PLAY_BUTTON_ICON_SIZE,
  playerTransportIconProps,
} from '@shared/ui/icons/playerActionIcon';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useEffectiveLocation } from '@shared/lib/hooks/useEffectiveLocation';
import { useStore } from 'react-redux';
import type { RootState } from '@shared/model/appStore/types';
import { useAppDispatch } from '@shared/lib/hooks/useAppDispatch';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { playerActions, toPlayerTracks } from '@features/player';
import { restartCurrentTrackPlayback } from '@features/player/lib/restartCurrentTrackPlayback';
import { normalizeTrackIdString } from '@shared/lib/tracks/normalizeTrackIdString';
import type { AlbumDetails, TrackDetails } from '@entities/album/model/albumDetails';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { useLang } from '@app/providers/lang';
import { gaEvent } from '@shared/lib/analytics';
import { TrackList } from '@entities/track/ui/TrackList';
import { getUserAudioUrl } from '@shared/api/albums';
import { emptyStringMediaSrc } from '@shared/lib/media/optionalMediaUrl';
import { useSiteArtistDisplayName } from '@shared/lib/hooks/useSiteArtistDisplayName';
import { buildArtistPagePath } from '@shared/lib/seo/publicPagePaths';
import { fallbackAlbumClientId } from '@shared/lib/albumClientId';
import { useArchiveAccessModal } from '@shared/lib/archiveAccessModal';
import { refreshPremiumContentForArchiveChange } from '@features/artistArchive';
import {
  formatAlbumDisplayFullName,
  readStoredProfileDisplayName,
} from '@shared/lib/profileDisplayName';
import { normalizeTrackVisibility } from '@shared/lib/tracks/trackVisibility';
import {
  isTrackPlaybackBlocked,
  resolveFirstPlayableIndex,
} from '@shared/lib/tracks/trackPlayback';
import { isAdditionalContentDownloadBlocked } from '@shared/lib/albums/albumAdditionalContent';
import { AlbumAdditionalContentPublicRow } from './AlbumAdditionalContentPublicRow';
import { AlbumTracksEmptyState } from './AlbumTracksEmptyState';
import { AlbumPageDescription } from './AlbumPageDescription';
import { AlbumCommentsSection } from '@features/albumComments';
import '@features/share/ui/style.scss';
import './style.scss';

/** Сигнатура для React.memo — иначе при смене visibility/playbackLocked без смены albumId список не обновлялся. */
function albumTracksMemoSignature(album: AlbumDetails): string {
  const ac = album.additionalContent;
  const acSig = ac
    ? `${ac.title}\0${ac.visibility}\0${ac.fileSizeBytes}\0${ac.photoCount}\0${isAdditionalContentDownloadBlocked(ac) ? 1 : 0}`
    : '';
  const head = `${album.albumId}\0${album.title}\0${String((album.cover ?? '').length)}\0${album.description ?? ''}\0${acSig}`;
  const tail = (album.tracks ?? [])
    .map(
      (t) =>
        `${String(t.id)}\t${t.title ?? ''}\t${normalizeTrackVisibility(t.visibility)}\t${isTrackPlaybackBlocked(t) ? 1 : 0}\t${t.hasStems === true ? 1 : 0}\t${String((t.src ?? '').length)}\t${t.duration ?? ''}`
    )
    .join('\n');
  return `${head}\n${tail}`;
}

/**
 * Преобразует треки, заменяя пути к аудио файлам на Supabase Storage URL, если это включено
 */
function transformTracksForStorage(tracks: TrackDetails[], albumUserId?: string): TrackDetails[] {
  return tracks.map((track) => {
    if (isTrackPlaybackBlocked(track)) {
      return { ...track, src: '' };
    }
    return {
      ...track,
      src: emptyStringMediaSrc(
        getUserAudioUrl(track.src, undefined, albumUserId),
        'AlbumTracks:transformTracksForStorage',
        { trackId: track.id, albumUserId }
      ),
    };
  });
}

/**
 * Компонент отображает список треков и управляет аудиоплеером.
 * Клик по треку запускает воспроизведение, меню открывает текст песни.
 */
const AlbumTracksComponent = ({
  album,
  isOwner = false,
  ownerDashboardAlbumId,
  shareUrl,
}: {
  album: AlbumDetails;
  isOwner?: boolean;
  ownerDashboardAlbumId?: string | null;
  shareUrl?: string;
}) => {
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const activeIndexRef = useRef(0);
  const playlistLengthRef = useRef(0);

  const { lang } = useLang();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));

  const location = useEffectiveLocation();
  const navigate = useNavigate();

  const artistSlugFromUrl = useMemo(() => {
    const raw = new URLSearchParams(location.search).get('artist');
    const t = raw?.trim();
    return t || null;
  }, [location.search]);

  const { displayName: siteArtistName } = useSiteArtistDisplayName(lang, {
    artistSlug: artistSlugFromUrl,
  });

  const { requestAccess } = useArchiveAccessModal();

  const resolvedSiteArtist = useMemo(
    () => siteArtistName.trim() || readStoredProfileDisplayName().trim(),
    [siteArtistName]
  );
  const displayArtistLabel = resolvedSiteArtist ? resolvedSiteArtist : '—';
  const artistHubPath = buildArtistPagePath(lang, artistSlugFromUrl ?? '');
  const fullNameMeta = useMemo(
    () => formatAlbumDisplayFullName(resolvedSiteArtist, album.title),
    [resolvedSiteArtist, album.title]
  );

  /** Треки для страницы альбома: скрытые (visibility=hidden) не показываем, даже если стемы публичны. */
  const albumPageTracks = useMemo(
    () => (album.tracks ?? []).filter((t) => normalizeTrackVisibility(t.visibility) !== 'hidden'),
    [album.tracks]
  );

  const displayArtistLabelRef = useRef(displayArtistLabel);
  const fullNameMetaRef = useRef(fullNameMeta);
  useLayoutEffect(() => {
    displayArtistLabelRef.current = displayArtistLabel;
    fullNameMetaRef.current = fullNameMeta;
  }, [displayArtistLabel, fullNameMeta]);

  // UI словарь загружается через loader

  useEffect(() => {
    const unsubscribe = store.subscribe(() => {
      const state = store.getState().player;
      activeIndexRef.current = state.currentTrackIndex;
    });
    activeIndexRef.current = store.getState().player.currentTrackIndex;
    return unsubscribe;
  }, [store]);

  useEffect(() => {
    playlistLengthRef.current = store.getState().player.playlist.length;
  }, [store]);

  useEffect(() => {
    const onArchiveChanged = () => {
      refreshPremiumContentForArchiveChange(dispatch, artistSlugFromUrl);
    };
    window.addEventListener('archive:changed', onArchiveChanged);
    return () => window.removeEventListener('archive:changed', onArchiveChanged);
  }, [artistSlugFromUrl, dispatch]);

  const openPlayer = useCallback(
    (trackIndex: number, options?: { openFullScreen?: boolean }) => {
      const albumId = fallbackAlbumClientId(album);
      const playlist = albumPageTracks;
      const playableIndex = resolveFirstPlayableIndex(playlist, trackIndex);
      if (playableIndex === -1) {
        return;
      }
      const selectedTrack = playlist[playableIndex];

      const stateBefore = store.getState().player;
      const playerAlbumId = (stateBefore.albumMeta?.albumId ?? stateBefore.albumId ?? '').trim();
      const currentTrack = stateBefore.playlist[stateBefore.currentTrackIndex];
      const sameAlbumSession =
        playerAlbumId !== '' && playerAlbumId === albumId.trim() && stateBefore.playlist.length > 0;
      const sameTrack =
        currentTrack &&
        selectedTrack &&
        normalizeTrackIdString(currentTrack.id) === normalizeTrackIdString(selectedTrack.id);

      if (sameAlbumSession && sameTrack) {
        restartCurrentTrackPlayback(dispatch, stateBefore.time.duration);
        dispatch(playerActions.requestPlay());
        if (options?.openFullScreen !== false) {
          navigate(
            {
              pathname: location.pathname,
              search: location.search || undefined,
              hash: '#player',
            },
            { replace: false }
          );
        }
        return;
      }

      dispatch(
        playerActions.setPlaylist(
          toPlayerTracks(transformTracksForStorage(playlist, album.userId), albumId)
        )
      );

      if (selectedTrack) {
        const currentState = store.getState().player;
        const actualPlaylist = currentState.playlist;
        const actualIndex = actualPlaylist.findIndex((track) => track.id === selectedTrack.id);
        if (actualIndex !== -1) {
          dispatch(playerActions.setCurrentTrackIndex(actualIndex));
        } else {
          dispatch(playerActions.setCurrentTrackIndex(playableIndex));
        }
      } else {
        dispatch(playerActions.setCurrentTrackIndex(0));
      }

      dispatch(playerActions.setAlbumInfo({ albumId, albumTitle: album.title }));
      dispatch(
        playerActions.setAlbumMeta({
          albumId,
          userId: album.userId ?? null,
          publicSlug: artistSlugFromUrl ?? undefined,
          album: album.title,
          artist: displayArtistLabel,
          fullName: fullNameMeta,
          cover: album.cover ?? null,
          ...(album.playerBackground ? { playerBackground: album.playerBackground } : {}),
        })
      );
      dispatch(
        playerActions.setSourceLocation({
          pathname: location.pathname,
          search: location.search || undefined,
        })
      );
      dispatch(playerActions.requestPlay());

      if (options?.openFullScreen !== false) {
        navigate(
          {
            pathname: location.pathname,
            search: location.search || undefined,
            hash: '#player',
          },
          { replace: false }
        );
      }
    },
    [
      dispatch,
      album,
      albumPageTracks,
      location.pathname,
      location.search,
      navigate,
      store,
      displayArtistLabel,
      fullNameMeta,
      artistSlugFromUrl,
    ]
  );

  const handleTrackSelect = useCallback(
    ({
      index,
      track,
      isActive,
      isPlayingNow,
    }: {
      index: number;
      track: TrackDetails;
      isActive: boolean;
      isPlayingNow: boolean;
    }) => {
      if (isTrackPlaybackBlocked(track)) {
        void requestAccess({
          artistUserId: album.userId,
          artistSlug: artistSlugFromUrl,
          onAccessGranted: () => {
            void openPlayer(index, { openFullScreen: false });
          },
        });
        return;
      }

      if (isActive) {
        if (isPlayingNow) {
          store.dispatch(playerActions.pause());
        } else {
          store.dispatch(playerActions.play());
        }
        return;
      }

      gaEvent('track_select', {
        album_id: album.albumId,
        album_title: album.title,
        track_id: track.id,
        track_title: track.title,
        lang,
      });

      void openPlayer(index, { openFullScreen: false });
    },
    [album, album.userId, artistSlugFromUrl, lang, openPlayer, requestAccess, store]
  );

  const playText = ui?.buttons?.playButton ?? 'Play';
  const hasPlayableTrack = useMemo(
    () => resolveFirstPlayableIndex(albumPageTracks, 0) !== -1,
    [albumPageTracks]
  );
  const albumGetAccessText =
    ui?.buttons?.albumPlayGetAccess ?? (lang === 'ru' ? 'Получить доступ' : 'Get access');
  const albumPlayButtonLabel = hasPlayableTrack ? playText : albumGetAccessText;
  const hasTracks = albumPageTracks.length > 0;

  return (
    <>
      <h2 className="album-title">{album.title}</h2>

      {displayArtistLabel !== '—' && (
        <h3 className="album-artist">
          {artistSlugFromUrl ? (
            <Link to={artistHubPath}>{displayArtistLabel}</Link>
          ) : (
            displayArtistLabel
          )}
        </h3>
      )}

      {hasTracks ? (
        <div className="wrapper-album-play">
          <button
            type="button"
            className="album-play"
            aria-label={albumPlayButtonLabel}
            onClick={() => {
              gaEvent('player_open', {
                album_id: album.albumId,
                album_title: album.title,
                lang,
              });
              const firstPlayable = resolveFirstPlayableIndex(albumPageTracks, 0);
              if (firstPlayable === -1) {
                void requestAccess({
                  artistUserId: album.userId,
                  artistSlug: artistSlugFromUrl,
                  onAccessGranted: () => {
                    void openPlayer(0, { openFullScreen: false });
                  },
                });
                return;
              }
              void openPlayer(firstPlayable, {
                openFullScreen: false,
              });
            }}
          >
            <span className="album-play__icon" aria-hidden>
              {hasPlayableTrack ? (
                <Play
                  {...playerTransportIconProps(ALBUM_PLAY_BUTTON_ICON_SIZE, {
                    className: 'album-play__icon-svg album-play__icon-svg--play',
                  })}
                />
              ) : (
                <Lock
                  {...dashboardActionIconProps({
                    size: ALBUM_PLAY_BUTTON_ICON_SIZE,
                    className: 'album-play__icon-svg',
                  })}
                />
              )}
            </span>
          </button>
        </div>
      ) : null}

      {hasTracks ? (
        <TrackList
          tracks={albumPageTracks}
          album={{
            albumId: album.albumId,
            title: album.title,
            userId: album.userId,
            publicSlug: artistSlugFromUrl ?? undefined,
          }}
          onSelectTrack={handleTrackSelect}
          store={store}
        />
      ) : null}

      {album.additionalContent &&
      album.additionalContent.visibility !== 'hidden' &&
      artistSlugFromUrl ? (
        <div className="tracks album-additional-content-public-list" role="list">
          <AlbumAdditionalContentPublicRow
            artistSlug={artistSlugFromUrl}
            artistUserId={album.userId}
            albumId={album.albumId}
            content={album.additionalContent}
            lang={lang}
            downloadAriaLabel={ui?.buttons?.downloadArchive ?? 'Download archive'}
          />
        </div>
      ) : null}

      <AlbumPageDescription description={album.description ?? ''} albumTitle={album.title} />

      {hasTracks && artistSlugFromUrl && album.albumId && shareUrl ? (
        <AlbumCommentsSection
          albumId={album.albumId}
          artistSlug={artistSlugFromUrl}
          shareUrl={shareUrl}
        />
      ) : null}

      {!hasTracks ? (
        <AlbumTracksEmptyState
          ui={ui}
          isOwner={isOwner}
          ownerDashboardAlbumId={ownerDashboardAlbumId ?? album.albumId}
        />
      ) : null}
    </>
  );
};

export default React.memo(AlbumTracksComponent, (prevProps, nextProps) => {
  return (
    albumTracksMemoSignature(prevProps.album) === albumTracksMemoSignature(nextProps.album) &&
    prevProps.isOwner === nextProps.isOwner &&
    prevProps.ownerDashboardAlbumId === nextProps.ownerDashboardAlbumId &&
    prevProps.shareUrl === nextProps.shareUrl
  );
});
