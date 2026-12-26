import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { Pencil as PencilIcon, Trash2 as Trash2Icon } from 'lucide-react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';

import { getAlbumPublishHintKey } from '@entities/album/lib/isAlbumReadyToPublish';
import { mergeAlbumPublishTracksFromUi } from '@entities/album/lib/mergeAlbumPublishTracksFromUi';
import { inferPipelineAvailableFromClientTracks } from '@shared/lib/tracks/trackPublishReadiness';
import { isAlbumPublished } from '@entities/album/lib/albumPublication';
import { hasPublishedPublicReleases } from '@entities/album/lib/hasPublishedPublicReleases';
import { getAlbumListDraftBadge } from '@entities/album/lib/albumLifecycleStatus';
import { AlbumCoverImage } from '@entities/album';
import type { AlbumData } from '@entities/album/lib/transformEditableAlbumData';
import type { AlbumEditable, IInterface } from '@models';
import type { SupportedLang } from '@shared/model/lang';
import type { TrackVisibility } from '@shared/lib/tracks/trackVisibility';
import { EmailVerificationOnboarding } from '@shared/lib/emailVerification';
import { SubscriberContentLockIcon } from '@shared/ui/icons/SubscriberContentLockIcon';
import {
  DashboardButton,
  DashboardCard,
  DashboardExpandableRowTrigger,
  DashboardLoadingState,
} from '@shared/ui/dashboard';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import {
  getDashboardRowFlashProps,
  type DashboardRowFlash,
} from '../../lib/dashboardRowStateFlash';
import { DashboardExpandChevron } from '../../lib/dashboardExpandChevron';
import { useDashboardAccordionOnboarding } from '../../lib/dashboardAccordionOnboarding';
import { bindDashboardPreloadIntentHandlers } from '../../lib/bindDashboardPreloadIntentHandlers';
import { releaseAlbumExpandTriggerFocus } from '../../lib/releaseAlbumExpandTriggerFocus';
import { AlbumAccessControl } from './AlbumAccessControl';
import { AlbumLifecycleBadge } from './AlbumLifecycleBadge';
import { AlbumNoTracksEmptyState } from './AlbumNoTracksEmptyState';
import { AlbumsEmptyState } from './AlbumsEmptyState';
import { getAlbumVisibilityFromIsPublic } from './albumVisibilityOptions';
import { AlbumAdditionalContentSection } from './AlbumAdditionalContentSection';
import { SortableTrackItem } from './SortableTrackItem';
import type { LyricsAction } from './trackLyricsHelpers';
import './AlbumsTab.scss';

type AlbumsTabContentProps = {
  emailVerified: boolean;
  initialLoading: boolean;
  tabActive: boolean;
  albumsData: AlbumData[];
  albumsFromStore: AlbumEditable[];
  expandedAlbumId: string | null;
  onSetExpandedAlbumId: (albumId: string | null) => void;
  expandedTrackId: string | null;
  onSetExpandedTrackId: (trackId: string | null) => void;
  albumAccessMenuAlbumId: string | null;
  publishingAlbumId: string | null;
  isUploadingTracks: Record<string, boolean>;
  uploadProgress: Record<string, number>;
  dashboardRowFlashes: Record<string, DashboardRowFlash>;
  ui: IInterface | null;
  lang: SupportedLang;
  userId: string | null;
  trackUploadSectionRefs: React.MutableRefObject<Record<string, HTMLDivElement | null>>;
  fileInputRefs: React.MutableRefObject<Record<string, HTMLInputElement | null>>;
  pendingTrackUploadAlbumId?: string | null;
  onPendingTrackUploadHandled?: () => void;
  pendingFocusTrackKey?: string | null;
  onPendingFocusTrackHandled?: () => void;
  onCreateAlbum: () => void;
  onEditAlbum: (albumId: string) => void;
  onPreloadEditAlbum?: () => void;
  onToggleAlbum: (albumId: string) => void;
  onAlbumAccessMenuChange: (albumId: string | null) => void;
  onAlbumVisibilityChange: (
    albumId: string,
    visibility: Extract<TrackVisibility, 'public' | 'hidden'>
  ) => void;
  onTrackUpload: (albumId: string, files: FileList) => void;
  onCancelTrackUpload: (albumId: string) => void;
  onDragEnd: (event: DragEndEvent, albumId: string) => void;
  onDeleteTrack: (albumId: string, trackId: string, trackTitle: string) => void;
  onTrackTitleChange: (albumId: string, trackId: string, newTitle: string) => Promise<void>;
  onTrackVisibilityChange: (
    albumId: string,
    trackId: string,
    visibility: TrackVisibility
  ) => Promise<void>;
  onDeleteAlbum: (albumId: string) => void;
  onPublishAlbum: (albumId: string) => void;
  onLyricsAction: (
    action: LyricsAction,
    albumId: string,
    trackId: string,
    trackTitle: string
  ) => void;
  onPreloadLyrics?: () => void;
  retryingTrackProcessingId?: string | null;
  onRetryTrackProcessing?: (albumId: string, trackId: string) => void;
  replacingTrackId?: string | null;
  onReplaceTrackAudio?: (albumId: string, trackId: string, trackTitle: string, file: File) => void;
  additionalContentAccessMenuAlbumId: string | null;
  onAdditionalContentAccessMenuChange: (albumId: string | null) => void;
  isUploadingAdditionalContent: Record<string, boolean>;
  additionalContentUploadProgress: Record<string, number>;
  onAdditionalContentUpload: (albumId: string, file: File) => void;
  onAdditionalContentTitleChange: (albumId: string, title: string) => Promise<void>;
  onAdditionalContentVisibilityChange: (
    albumId: string,
    visibility: TrackVisibility
  ) => Promise<void>;
  onAdditionalContentDeleteRequest: (albumId: string, title: string) => void;
};

const albumTrackKey = (albumId: string, trackId: string) => `${albumId}:${trackId}`;

const TRACK_UPLOAD_ACCEPT = 'audio/*,.wav,.flac,.aiff,.aif,.mp3,.m4a,.ogg,.opus';

function TrackUploadFormatsHint({ ui }: { ui: IInterface | null }) {
  return (
    <p className="user-dashboard__track-upload-hint">
      {ui?.dashboard?.trackUploadFormatsHint ??
        'Supported: MP3, WAV, FLAC, M4A, OGG, Opus. Max 50 MB per file.'}
    </p>
  );
}

export function AlbumsTabContent({
  emailVerified,
  initialLoading,
  tabActive,
  albumsData,
  albumsFromStore,
  expandedAlbumId,
  onSetExpandedAlbumId,
  expandedTrackId,
  onSetExpandedTrackId,
  albumAccessMenuAlbumId,
  publishingAlbumId,
  isUploadingTracks,
  uploadProgress,
  dashboardRowFlashes,
  ui,
  lang,
  userId,
  trackUploadSectionRefs,
  fileInputRefs,
  pendingTrackUploadAlbumId,
  onPendingTrackUploadHandled,
  pendingFocusTrackKey,
  onPendingFocusTrackHandled,
  onCreateAlbum,
  onEditAlbum,
  onPreloadEditAlbum,
  onToggleAlbum,
  onAlbumAccessMenuChange,
  onAlbumVisibilityChange,
  onTrackUpload,
  onCancelTrackUpload,
  onDragEnd,
  onDeleteTrack,
  onTrackTitleChange,
  onTrackVisibilityChange,
  onDeleteAlbum,
  onPublishAlbum,
  onLyricsAction,
  onPreloadLyrics,
  retryingTrackProcessingId,
  onRetryTrackProcessing,
  replacingTrackId,
  onReplaceTrackAudio,
  additionalContentAccessMenuAlbumId,
  onAdditionalContentAccessMenuChange,
  isUploadingAdditionalContent,
  additionalContentUploadProgress,
  onAdditionalContentUpload,
  onAdditionalContentTitleChange,
  onAdditionalContentVisibilityChange,
  onAdditionalContentDeleteRequest,
}: AlbumsTabContentProps) {
  const editAlbumPreloadHandlers = bindDashboardPreloadIntentHandlers(onPreloadEditAlbum);
  const artistInCatalog = useMemo(
    () => hasPublishedPublicReleases(albumsFromStore),
    [albumsFromStore]
  );

  const { markUserInteracted } = useDashboardAccordionOnboarding({
    scope: 'albums',
    enabled: emailVerified && tabActive,
    dataReady: !initialLoading && albumsData.length > 0,
    albums: albumsData,
    expandedAlbumId,
    expandedTrackId,
    onExpandAlbum: onSetExpandedAlbumId,
    onExpandTrack: onSetExpandedTrackId,
    buildTrackKey: albumTrackKey,
  });

  const handleAlbumToggle = useCallback(
    (albumId: string) => {
      markUserInteracted();
      onToggleAlbum(albumId);
    },
    [markUserInteracted, onToggleAlbum]
  );

  const handleTrackToggle = useCallback(
    (trackKey: string, isTrackOpen: boolean) => {
      markUserInteracted();
      onSetExpandedTrackId(isTrackOpen ? null : trackKey);
    },
    [markUserInteracted, onSetExpandedTrackId]
  );

  const prevExpandedAlbumIdRef = useRef<string | null>(expandedAlbumId);

  useEffect(() => {
    const previousAlbumId = prevExpandedAlbumIdRef.current;
    prevExpandedAlbumIdRef.current = expandedAlbumId;

    if (previousAlbumId === null && expandedAlbumId !== null) {
      return;
    }

    if (previousAlbumId !== expandedAlbumId) {
      onSetExpandedTrackId(null);
    }
  }, [expandedAlbumId, onSetExpandedTrackId]);

  const openTrackUploadForAlbum = useCallback(
    (albumId: string) => {
      const input = fileInputRefs.current[albumId];
      if (input) {
        input.click();
      }
    },
    [fileInputRefs]
  );

  useEffect(() => {
    if (!pendingTrackUploadAlbumId || expandedAlbumId !== pendingTrackUploadAlbumId) {
      return;
    }

    openTrackUploadForAlbum(pendingTrackUploadAlbumId);
    onPendingTrackUploadHandled?.();
  }, [
    pendingTrackUploadAlbumId,
    expandedAlbumId,
    openTrackUploadForAlbum,
    onPendingTrackUploadHandled,
  ]);

  useEffect(() => {
    if (!pendingFocusTrackKey || expandedAlbumId === null) {
      return;
    }

    const [albumId] = pendingFocusTrackKey.split(':');
    if (expandedAlbumId !== albumId) {
      return;
    }

    onSetExpandedTrackId(pendingFocusTrackKey);
    onPendingFocusTrackHandled?.();
  }, [pendingFocusTrackKey, expandedAlbumId, onPendingFocusTrackHandled, onSetExpandedTrackId]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const publishHintCopy = useMemo(
    () => ({
      cover:
        ui?.dashboard?.albumPublishHintNeedsCover ??
        (lang !== 'ru'
          ? 'Upload album cover art to publish this album.'
          : 'Загрузите обложку альбома для публикации.'),
      fields:
        ui?.dashboard?.albumPublishHintNeedsFields ??
        (lang !== 'ru'
          ? 'Complete all required album fields to publish.'
          : 'Заполните все обязательные поля альбома для публикации.'),
      tracks:
        ui?.dashboard?.albumPublishHintNeedsTracks ??
        (lang !== 'ru'
          ? 'Upload at least one track to publish this album.'
          : 'Загрузите хотя бы один трек для публикации альбома.'),
      processing:
        ui?.dashboard?.albumPublishHintTracksProcessing ??
        (lang !== 'ru'
          ? 'Wait until all tracks finish processing before publishing.'
          : 'Дождитесь окончания обработки всех треков перед публикацией.'),
      processingFailed:
        ui?.dashboard?.albumPublishHintTracksFailed ??
        (lang !== 'ru'
          ? 'Some tracks failed processing. Retry or replace them before publishing.'
          : 'У некоторых треков ошибка обработки. Повторите или замените их перед публикацией.'),
    }),
    [lang, ui?.dashboard]
  );

  if (!emailVerified) {
    return <EmailVerificationOnboarding context="albums" />;
  }

  if (initialLoading) {
    return (
      <div className="user-dashboard__section">
        <DashboardLoadingState className="user-dashboard__tab-loading" />
      </div>
    );
  }

  if (albumsData.length === 0) {
    return (
      <AlbumsEmptyState
        ui={ui}
        onCreateAlbum={onCreateAlbum}
        onPreloadCreateAlbum={onPreloadEditAlbum}
      />
    );
  }

  return (
    <div className="user-dashboard__section">
      <div className="user-dashboard__albums-list">
        {albumsData.map((album) => {
          const isExpanded = expandedAlbumId === album.id;
          const albumFromStore = albumsFromStore.find(
            (a) => a.albumId === album.id || a.albumId === album.albumId
          );
          const albumDraftBadge = albumFromStore
            ? getAlbumListDraftBadge({
                ...albumFromStore,
                tracks:
                  album.tracks.length === 0
                    ? []
                    : (albumFromStore.tracks ?? []).slice(0, album.tracks.length),
              })
            : getAlbumListDraftBadge({
                artistDisplayName: '',
                album: album.title,
                fullName: album.title,
                description: '',
                cover: album.cover ?? '',
                release: {},
                buttons: {},
                details: [],
                tracks: [],
                isPublic: album.isPublic,
                isPublished: album.isPublished,
                copyrightRestricted: album.copyrightRestricted === true,
              });
          const albumIsPublished = albumFromStore
            ? isAlbumPublished(albumFromStore)
            : isAlbumPublished({
                isPublished: album.isPublished,
              });
          const albumVisibility = getAlbumVisibilityFromIsPublic(
            albumFromStore?.isPublic ?? album.isPublic
          );
          const albumCopyrightRestricted = albumFromStore?.copyrightRestricted === true;
          const albumPipelineAvailable = inferPipelineAvailableFromClientTracks(
            album.tracks.map((track) => ({
              trackId: track.id,
              processingStatus: track.processingStatus,
              src: track.src,
            }))
          );
          const mergedForPublish = albumFromStore
            ? mergeAlbumPublishTracksFromUi(albumFromStore, album)
            : null;
          const publishHintKey = mergedForPublish
            ? getAlbumPublishHintKey(mergedForPublish)
            : 'fields';
          const canPublishAlbum = publishHintKey === 'ready' && Boolean(albumFromStore);
          const isPublishingAlbum = publishingAlbumId === album.id;
          const showPublishControls = albumFromStore
            ? !isAlbumPublished(albumFromStore)
            : !isAlbumPublished({
                isPublished: album.isPublished,
              });
          const albumRowFlash = getDashboardRowFlashProps(
            `dashboard-album-row-${album.id}`,
            dashboardRowFlashes
          );

          return (
            <DashboardCard
              key={album.id}
              interactive
              className={clsx(
                'user-dashboard__album-card',
                'dashboard-album-row',
                albumRowFlash.className,
                {
                  'user-dashboard__album-card--expanded': isExpanded,
                }
              )}
              style={albumRowFlash.style}
              data-visibility-flash={albumRowFlash['data-visibility-flash']}
            >
              <DashboardExpandableRowTrigger
                id={`dashboard-album-row-${album.id}`}
                expanded={isExpanded}
                onToggle={() => handleAlbumToggle(album.id)}
                aria-label={isExpanded ? 'Collapse album' : 'Expand album'}
                className={clsx('user-dashboard__album-header', 'user-dashboard__album-item', {
                  'user-dashboard__album-item--access-menu-open':
                    albumAccessMenuAlbumId === album.id,
                })}
              >
                <span className="user-dashboard__expanded-track-chevron" aria-hidden>
                  <DashboardExpandChevron expanded={isExpanded} />
                </span>
                <div className="user-dashboard__album-thumbnail">
                  {album.cover ? (
                    <AlbumCoverImage
                      cover={album.cover}
                      userId={album.userId ?? userId ?? undefined}
                      alt={album.title}
                      contextAlbumId={album.id}
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <img src="/images/album-placeholder.png" alt={album.title} />
                  )}
                </div>
                <div className="user-dashboard__album-info">
                  <div className="user-dashboard__album-title-row">
                    <div className="user-dashboard__album-title">{album.title}</div>
                    <AlbumLifecycleBadge
                      status={albumDraftBadge}
                      ui={ui ?? undefined}
                      lang={lang}
                    />
                  </div>
                  {album.releaseDate ? (
                    <div className="user-dashboard__album-date">{album.releaseDate}</div>
                  ) : (
                    <div className="user-dashboard__album-year">{album.year}</div>
                  )}
                </div>
                {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- stop row toggle; controls inside are native buttons */}
                <div
                  className="user-dashboard__album-item-actions"
                  onClick={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    releaseAlbumExpandTriggerFocus();
                  }}
                >
                  {albumIsPublished ? (
                    <AlbumAccessControl
                      albumId={album.id}
                      visibility={albumVisibility}
                      copyrightRestricted={albumCopyrightRestricted}
                      ui={ui ?? undefined}
                      lang={lang}
                      menuOpen={albumAccessMenuAlbumId === album.id}
                      onMenuOpenChange={(open) => onAlbumAccessMenuChange(open ? album.id : null)}
                      onPickVisibility={(v) => void onAlbumVisibilityChange(album.id, v)}
                      getRowElement={() =>
                        document.getElementById(`dashboard-album-row-${album.id}`)
                      }
                    />
                  ) : null}
                  <div className="user-dashboard__expanded-track-actions">
                    <DashboardButton
                      variant="icon"
                      onClick={(e) => {
                        e.stopPropagation();
                        const fromStore = albumsFromStore.find(
                          (a) => a.albumId === album.id || a.albumId === album.albumId
                        );
                        onEditAlbum(fromStore?.albumId ?? album.albumId ?? album.id);
                      }}
                      aria-label={ui?.dashboard?.editAlbum ?? 'Edit Album'}
                      {...editAlbumPreloadHandlers}
                    >
                      <PencilIcon {...dashboardActionIconProps()} />
                    </DashboardButton>
                    <DashboardButton
                      variant="icon"
                      className="user-dashboard__expanded-track-action-delete"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteAlbum(album.id);
                      }}
                      aria-label={ui?.dashboard?.deleteAlbum ?? 'Delete album'}
                    >
                      <Trash2Icon {...dashboardActionIconProps()} />
                    </DashboardButton>
                  </div>
                </div>
              </DashboardExpandableRowTrigger>

              {isExpanded ? (
                <div className="user-dashboard__album-body user-dashboard__album-expanded user-dashboard__album-expanded--kit">
                  <div
                    ref={(el) => {
                      trackUploadSectionRefs.current[album.id] = el;
                    }}
                    className="user-dashboard__track-upload"
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const files = e.dataTransfer.files;
                      if (files.length > 0) {
                        onTrackUpload(album.id, files);
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onDragEnter={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                  >
                    {isUploadingTracks[album.id] ? (
                      <div className="user-dashboard__track-upload-progress">
                        <div className="user-dashboard__track-upload-text">
                          {ui?.dashboard?.uploadingTracks ?? 'Uploading tracks…'}{' '}
                          {Math.round(uploadProgress[album.id] || 0)}%
                        </div>
                        <div className="user-dashboard__track-upload-progress-bar">
                          <div
                            className="user-dashboard__track-upload-progress-fill"
                            style={{
                              width: `${uploadProgress[album.id] || 0}%`,
                              transition: 'width 0.3s ease',
                            }}
                          />
                        </div>
                        <DashboardButton
                          variant="outline"
                          className="user-dashboard__cancel-upload-button"
                          onClick={() => onCancelTrackUpload(album.id)}
                        >
                          {ui?.dashboard?.cancelTrackUpload ?? 'Cancel upload'}
                        </DashboardButton>
                      </div>
                    ) : album.tracks.length === 0 ? (
                      <>
                        <input
                          ref={(el) => {
                            fileInputRefs.current[album.id] = el;
                          }}
                          type="file"
                          multiple
                          accept={TRACK_UPLOAD_ACCEPT}
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            const files = e.target.files;
                            if (files && files.length > 0) {
                              onTrackUpload(album.id, files);
                            }
                            if (e.target) {
                              e.target.value = '';
                            }
                          }}
                        />
                        <AlbumNoTracksEmptyState
                          ui={ui}
                          lang={lang}
                          artistInCatalog={artistInCatalog}
                          onUploadTracks={() => openTrackUploadForAlbum(album.id)}
                          className="user-dashboard__album-no-tracks-empty"
                        />
                        <TrackUploadFormatsHint ui={ui} />
                      </>
                    ) : (
                      <>
                        <div className="user-dashboard__track-upload-text">
                          {ui?.dashboard?.dropTracksHere ?? 'Drop tracks here or'}
                        </div>
                        <input
                          ref={(el) => {
                            fileInputRefs.current[album.id] = el;
                          }}
                          type="file"
                          multiple
                          accept={TRACK_UPLOAD_ACCEPT}
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            const files = e.target.files;
                            if (files && files.length > 0) {
                              onTrackUpload(album.id, files);
                            }
                            if (e.target) {
                              e.target.value = '';
                            }
                          }}
                        />
                        <DashboardButton
                          variant="outline"
                          className="user-dashboard__choose-files-button"
                          disabled={isUploadingTracks[album.id]}
                          onClick={() => openTrackUploadForAlbum(album.id)}
                        >
                          {ui?.dashboard?.chooseFiles ?? 'Choose files'}
                        </DashboardButton>
                        <TrackUploadFormatsHint ui={ui} />
                      </>
                    )}
                  </div>

                  {album.tracks.length > 0 ? (
                    <DndContext
                      sensors={sensors}
                      collisionDetection={closestCenter}
                      onDragEnd={(event) => onDragEnd(event, album.id)}
                    >
                      <SortableContext
                        items={album.tracks.map((track) => track.id)}
                        strategy={verticalListSortingStrategy}
                      >
                        <div className="user-dashboard__expanded-tracks">
                          {album.tracks.map((track, trackIndex) => {
                            const trackKey = albumTrackKey(album.id, track.id);
                            const isTrackOpen = expandedTrackId === trackKey;

                            return (
                              <SortableTrackItem
                                key={track.id}
                                track={track}
                                displayIndex={trackIndex + 1}
                                albumId={album.albumId}
                                lyricsAlbumId={album.id}
                                isOpen={isTrackOpen}
                                onToggle={() => handleTrackToggle(trackKey, isTrackOpen)}
                                onDelete={onDeleteTrack}
                                onTitleChange={onTrackTitleChange}
                                onVisibilityChange={onTrackVisibilityChange}
                                onLyricsAction={onLyricsAction}
                                onPreloadLyrics={onPreloadLyrics}
                                rowFlash={dashboardRowFlashes[`dashboard-track-row-${track.id}`]}
                                ui={ui ?? undefined}
                                retryingTrackProcessingId={retryingTrackProcessingId}
                                onRetryTrackProcessing={onRetryTrackProcessing}
                                replacingTrackId={replacingTrackId}
                                onReplaceTrackAudio={onReplaceTrackAudio}
                                replaceAudioDisabled={Boolean(isUploadingTracks[album.id])}
                                suppressProcessingStatus={Boolean(isUploadingTracks[album.id])}
                                pipelineAvailable={albumPipelineAvailable}
                              />
                            );
                          })}
                        </div>
                      </SortableContext>
                    </DndContext>
                  ) : null}

                  <AlbumAdditionalContentSection
                    albumId={album.id}
                    content={
                      albumsFromStore.find(
                        (a) => a.albumId === album.albumId || a.albumId === album.id
                      )?.additionalContent ?? album.additionalContent
                    }
                    ui={ui ?? undefined}
                    lang={lang}
                    uploading={Boolean(isUploadingAdditionalContent[album.id])}
                    uploadProgress={additionalContentUploadProgress[album.id] ?? 0}
                    accessMenuOpen={additionalContentAccessMenuAlbumId === album.id}
                    onAccessMenuOpenChange={(open) =>
                      onAdditionalContentAccessMenuChange(open ? album.id : null)
                    }
                    onPickFile={onAdditionalContentUpload}
                    onReplaceFile={onAdditionalContentUpload}
                    onTitleChange={onAdditionalContentTitleChange}
                    onVisibilityChange={onAdditionalContentVisibilityChange}
                    onDeleteRequest={onAdditionalContentDeleteRequest}
                  />

                  {showPublishControls ? (
                    <div className="user-dashboard__album-publish-footer">
                      <div className="user-dashboard__album-publish-actions">
                        <button
                          type="button"
                          className="user-dashboard__publish-album-button"
                          disabled={!canPublishAlbum || isPublishingAlbum}
                          title={
                            isPublishingAlbum
                              ? (ui?.dashboard?.editAlbumModal?.buttons?.saving ?? 'Saving...')
                              : (ui?.dashboard?.editAlbumModal?.buttons?.publishAlbum ??
                                'Publish album')
                          }
                          aria-label={
                            isPublishingAlbum
                              ? (ui?.dashboard?.editAlbumModal?.buttons?.saving ?? 'Saving...')
                              : (ui?.dashboard?.editAlbumModal?.buttons?.publishAlbum ??
                                'Publish album')
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!canPublishAlbum || isPublishingAlbum) {
                              return;
                            }
                            void onPublishAlbum(album.id);
                          }}
                        >
                          {isPublishingAlbum ? (
                            (ui?.dashboard?.editAlbumModal?.buttons?.saving ?? 'Saving...')
                          ) : (
                            <>
                              {!canPublishAlbum ? <SubscriberContentLockIcon size={18} /> : null}
                              {ui?.dashboard?.editAlbumModal?.buttons?.publishAlbum ??
                                'Publish album'}
                            </>
                          )}
                        </button>
                        {!canPublishAlbum && publishHintKey !== 'ready' ? (
                          <p className="user-dashboard__publish-album-hint">
                            {publishHintKey === 'cover'
                              ? publishHintCopy.cover
                              : publishHintKey === 'tracks'
                                ? publishHintCopy.tracks
                                : publishHintKey === 'processing'
                                  ? publishHintCopy.processing
                                  : publishHintKey === 'processingFailed'
                                    ? publishHintCopy.processingFailed
                                    : publishHintCopy.fields}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </DashboardCard>
          );
        })}
      </div>

      <div className="user-dashboard__albums-upload-divider" aria-hidden />

      <div className="user-dashboard__upload-action">
        <DashboardButton variant="primary" onClick={onCreateAlbum} {...editAlbumPreloadHandlers}>
          {ui?.dashboard?.uploadNewAlbum ?? 'Upload New Album'}
        </DashboardButton>
      </div>
    </div>
  );
}
