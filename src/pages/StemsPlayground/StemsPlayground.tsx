// src/pages/StemsPlayground/StemsPlayground.tsx
import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { List as ListIcon, Save as SaveIcon } from 'lucide-react';
import { StemsPlaygroundSeoHelmet } from './StemsPlaygroundSeoHelmet';
import { useNavigate, useParams } from 'react-router-dom';
import {
  useEffectiveLocation,
  useEffectiveSearchParams,
} from '@shared/lib/hooks/useEffectiveLocation';
import { useLang } from '@app/providers/lang';
import { useAppDispatch } from '@shared/lib/hooks/useAppDispatch';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { selectPublicArtistSlug, setPublicArtistSlug } from '@shared/model/currentArtist';
import { isAuthenticated } from '@shared/lib/auth';
import { useArtistPageBuilder } from '@shared/lib/hooks/useArtistPageBuilder';
import { selectDashboardAlbumsData } from '@entities/album';
import { transformEditableAlbumsToAlbumData } from '@entities/album/lib/transformEditableAlbumData';
import { withPublicArtistQuery } from '@shared/lib/publicArtistQueryLink';
import {
  buildArtistPagePath,
  buildLocalizedPublicPathWithArtist,
  buildSharedMixPagePath,
} from '@shared/lib/seo/publicPagePaths';
import { buildPublicSiteUrl } from '@shared/lib/publicSiteOrigin';
import { buildPublicPageHreflangUrls } from '@shared/lib/seo/buildPublicPageHreflangUrls';
import { useSiteArtistDisplayName } from '@shared/lib/hooks/useSiteArtistDisplayName';
import { ContextNav } from '@shared/ui/contextNav';
import { sanitizeReturnPath } from '@shared/lib/authReturnUrl';
import { buildAuthPath } from '@shared/lib/internalAppUrls';
import { useArchiveAccessModal } from '@shared/lib/archiveAccessModal';
import { refreshPremiumContentForArchiveChange } from '@features/artistArchive';
import { toast } from '@shared/lib/toast';
import { MIX_TOAST_DURATION_MS } from '@shared/lib/toast/toastDurations';
import { DashboardButton } from '@shared/ui/dashboard';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import {
  createMix,
  deleteMix,
  getMyMixes,
  getSharedMix,
  type SavedMixApiError,
} from '@shared/api/savedMixes';
import type { SavedMix, SharedMix } from '@entities/savedMix';
import { useMixerCatalog } from './lib/useMixerCatalog';
import { useMixerNavigation } from './lib/useMixerNavigation';
import { resolveMixerTrackDeepLinkOutcome } from './lib/applyMixerTrackDeepLink';
import { readMixerTrackDeepLinkFromSearchParams } from './lib/readMixerTrackDeepLink';
import { formatTrackDuration } from './lib/formatTrackDuration';
import { pluralizeTracks, type TrackCountLabels } from './lib/pluralizeTracks';
import { MixerAlbumList } from './components/MixerAlbumList';
import { MixerTrackList } from './components/MixerTrackList';
import { MixerAlbumListSkeleton } from './components/MixerAlbumListSkeleton';
import { MixerTrackListSkeleton } from './components/MixerTrackListSkeleton';
import { MixerBackNav } from './components/MixerBackNav';
import { MixerPlayerPanelSkeleton } from './components/MixerPlayerPanelSkeleton';
import { MixerPlayerPanel, type MixerPlayerPanelHandle } from './components/MixerPlayerPanel';
import { SaveMixModal } from './components/SaveMixModal';
import { MyMixesModal } from './components/MyMixesModal';
import { StemsPlaygroundOwnerEmptyState } from './components/StemsPlaygroundOwnerEmptyState';
import { StemsPlaygroundVisitorEmptyState } from './components/StemsPlaygroundVisitorEmptyState';
import './style.scss';

export default function StemsPlayground() {
  const { lang } = useLang();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useEffectiveLocation();
  const { mixId } = useParams<{ mixId?: string }>();
  const [searchParams] = useEffectiveSearchParams();
  const publicArtistSlugFromStore = useAppSelector(selectPublicArtistSlug);
  const artistSlug = searchParams.get('artist')?.trim() || publicArtistSlugFromStore?.trim() || '';
  const publicArtistSlug = artistSlug || null;

  const trackDeepLink = useMemo(
    () => readMixerTrackDeepLinkFromSearchParams(searchParams, { mixId, artistSlug }),
    [searchParams, mixId, artistSlug]
  );
  const deepLinkAlbumId = trackDeepLink?.albumId ?? '';
  const deepLinkTrackId = trackDeepLink?.trackId ?? '';

  const { albums, loading, catalogHasStemAlbums, tracksLoadingAlbumId, loadAlbumTracks } =
    useMixerCatalog();
  const [deepLinkBrowseFallback, setDeepLinkBrowseFallback] = useState(false);
  const {
    view,
    selectedAlbum,
    selectedTrack,
    selectAlbum,
    selectTrack,
    openAlbumTrack,
    backToAlbums,
    backToTracks,
  } = useMixerNavigation(albums, {
    trackDeepLink: deepLinkBrowseFallback ? null : trackDeepLink,
  });

  const { requestAccess } = useArchiveAccessModal();

  const handleSelectAlbum = useCallback(
    (albumId: string) => {
      selectAlbum(albumId);
      void loadAlbumTracks(albumId);
    },
    [selectAlbum, loadAlbumTracks]
  );

  const handleSelectTrack = useCallback(
    (trackId: string) => {
      const track = selectedAlbum?.tracks.find((t) => t.id === trackId);
      if (track?.locked) {
        void requestAccess({
          artistUserId: selectedAlbum?.userId,
          artistSlug: publicArtistSlug ?? undefined,
          onAccessGranted: () => {
            refreshPremiumContentForArchiveChange(dispatch, publicArtistSlug, {
              immediate: true,
            });
            if (selectedAlbum?.albumId) {
              void loadAlbumTracks(selectedAlbum.albumId, { force: true });
            }
          },
        });
        return;
      }
      selectTrack(trackId);
    },
    [selectedAlbum, publicArtistSlug, requestAccess, dispatch, selectTrack, loadAlbumTracks]
  );

  useEffect(() => {
    const onArchiveChanged = () => {
      refreshPremiumContentForArchiveChange(dispatch, publicArtistSlug);
      if (selectedAlbum?.albumId) {
        void loadAlbumTracks(selectedAlbum.albumId, { force: true });
      }
    };
    window.addEventListener('archive:changed', onArchiveChanged);
    return () => window.removeEventListener('archive:changed', onArchiveChanged);
  }, [dispatch, publicArtistSlug, selectedAlbum?.albumId, loadAlbumTracks]);

  const deepLinkHandledRef = useRef('');

  useEffect(() => {
    setDeepLinkBrowseFallback(false);
    deepLinkHandledRef.current = '';
  }, [artistSlug, deepLinkAlbumId, deepLinkTrackId]);

  useEffect(() => {
    if (!trackDeepLink || !artistSlug) return;
    if (catalogHasStemAlbums === false) {
      setDeepLinkBrowseFallback(true);
      return;
    }

    const key = `${artistSlug}:${deepLinkAlbumId}:${deepLinkTrackId}`;
    if (deepLinkHandledRef.current === key) return;

    let cancelled = false;

    void (async () => {
      const loaded = await loadAlbumTracks(deepLinkAlbumId);
      if (cancelled) return;

      const outcome = resolveMixerTrackDeepLinkOutcome(
        deepLinkAlbumId,
        deepLinkTrackId,
        loaded,
        openAlbumTrack
      );

      if (outcome.kind === 'pending') {
        return;
      }

      if (outcome.kind === 'tracks_list' && outcome.requestAccess) {
        setDeepLinkBrowseFallback(true);
        selectAlbum(outcome.albumId);
        deepLinkHandledRef.current = key;
        void requestAccess({
          artistUserId: loaded?.userId,
          artistSlug: publicArtistSlug ?? undefined,
          onAccessGranted: () => {
            refreshPremiumContentForArchiveChange(dispatch, publicArtistSlug, {
              immediate: true,
            });
            const reloadId = loaded?.albumId ?? deepLinkAlbumId;
            void loadAlbumTracks(reloadId, { force: true }).then((refreshed) => {
              const retry = resolveMixerTrackDeepLinkOutcome(
                deepLinkAlbumId,
                deepLinkTrackId,
                refreshed,
                openAlbumTrack
              );
              if (retry.kind === 'open_mixer') {
                setDeepLinkBrowseFallback(false);
                deepLinkHandledRef.current = key;
              }
            });
          },
        });
        return;
      }

      if (outcome.kind === 'tracks_list') {
        setDeepLinkBrowseFallback(true);
        selectAlbum(outcome.albumId);
      }

      deepLinkHandledRef.current = key;
    })();

    return () => {
      cancelled = true;
    };
  }, [
    trackDeepLink,
    artistSlug,
    deepLinkAlbumId,
    deepLinkTrackId,
    catalogHasStemAlbums,
    loadAlbumTracks,
    selectAlbum,
    openAlbumTrack,
    requestAccess,
    dispatch,
    publicArtistSlug,
  ]);

  const sectionRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<MixerPlayerPanelHandle | null>(null);

  const canonical = useMemo(() => {
    const localizedPath = mixId
      ? buildSharedMixPagePath(lang, mixId)
      : buildLocalizedPublicPathWithArtist(lang, '/stems', artistSlug);
    return buildPublicSiteUrl(localizedPath);
  }, [artistSlug, lang, mixId]);

  const hreflang = useMemo(
    () =>
      buildPublicPageHreflangUrls((routeLang) =>
        mixId
          ? buildSharedMixPagePath(routeLang, mixId)
          : buildLocalizedPublicPathWithArtist(routeLang, '/stems', artistSlug)
      ),
    [artistSlug, mixId]
  );

  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const stems = (ui?.stems ?? {}) as Record<string, string>;
  const buttons = (ui?.buttons ?? {}) as Record<string, string>;

  const pageTitle = stems.pageTitle ?? 'Mixer';
  const { displayName: siteArtistName } = useSiteArtistDisplayName(lang, {
    artistSlug: artistSlug || null,
  });
  const artistHubPath = buildArtistPagePath(lang, artistSlug);
  const selectAlbumHint = stems.selectAlbumHint ?? '';
  const seoDescription = selectAlbumHint || pageTitle;
  const noAlbumsLabel = stems.noAlbums ?? '';
  const { isOwner, ownerResolved } = useArtistPageBuilder(artistSlug);
  const dashboardAlbumsFromStore = useAppSelector(selectDashboardAlbumsData);

  const showEmptyCatalog = catalogHasStemAlbums === false && !loading && !mixId;
  const showEmptyCatalogResolving = showEmptyCatalog && !ownerResolved;
  const showOwnerEmptyCatalog = showEmptyCatalog && ownerResolved && isOwner;
  const showVisitorEmptyCatalog = showEmptyCatalog && ownerResolved && !isOwner;

  const dashboardAlbums = useMemo(
    () => transformEditableAlbumsToAlbumData(dashboardAlbumsFromStore, siteArtistName, lang),
    [dashboardAlbumsFromStore, siteArtistName, lang]
  );

  const trackCountLabels: TrackCountLabels = {
    one: stems.tracksCountOne ?? '{count}',
    few: stems.tracksCountFew ?? '{count}',
    many: stems.tracksCountMany ?? '{count}',
  };

  const playerLabels = {
    play: buttons.playButton ?? 'Play',
    pause: buttons.pause ?? 'Pause',
    solo: stems.solo ?? 'Solo',
    mute: stems.mute ?? 'Mute',
    stemsLoadError: stems.stemsLoadError ?? 'Could not load stems',
    retry: stems.retry ?? 'Retry',
    stemLoadFailed: stems.stemLoadFailed ?? 'Failed to load',
    playBlocked: stems.playBlocked ?? 'Tap Play again to start audio',
    partialStemsFailed: stems.partialStemsFailed ?? 'Some stems could not be loaded',
    trackPosition: stems.trackPosition ?? 'Track position',
  };

  // ── Saved Mixes state ─────────────────────────────────────────────
  const [saveOpen, setSaveOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [myMixesOpen, setMyMixesOpen] = useState(false);
  const [mixesLoading, setMixesLoading] = useState(false);
  const [mixes, setMixes] = useState<SavedMix[]>([]);
  const [busyMixId, setBusyMixId] = useState<string | null>(null);

  // ── Shared-link (read-only пресет) ────────────────────────────────
  const [sharedMix, setSharedMix] = useState<SharedMix | null>(null);
  const [sharedMixFetchState, setSharedMixFetchState] = useState<
    'idle' | 'loading' | 'error' | 'ok'
  >('idle');
  const [sharedMixFetchGeneration, setSharedMixFetchGeneration] = useState(0);
  const [sharedMixApplyError, setSharedMixApplyError] = useState(false);
  const sharedAppliedRef = useRef(false);

  const showToast = (message: string) => {
    if (!message) return;
    toast.show({
      variant: 'success',
      title: message,
      duration: MIX_TOAST_DURATION_MS,
      layer: 'top',
    });
  };

  const requireAuth = (): boolean => {
    if (isAuthenticated()) return true;
    const returnTo = sanitizeReturnPath(`${location.pathname}${location.search}`) ?? '/stems';
    const params = new URLSearchParams({ mode: 'login', returnTo });
    navigate(buildAuthPath(params), { state: { backgroundLocation: location } });
    return false;
  };

  const loadTrackMixes = useCallback(async () => {
    if (!selectedAlbum || !selectedTrack) {
      setMixes([]);
      return;
    }
    setMixesLoading(true);
    try {
      setMixes(
        await getMyMixes({
          albumId: selectedAlbum.albumId,
          trackId: selectedTrack.id,
        })
      );
    } catch (error) {
      const apiError = error as SavedMixApiError;
      if (apiError?.code === 'UNAUTHORIZED') {
        setMyMixesOpen(false);
        requireAuth();
      } else {
        console.error('[stems] load mixes failed', error);
        showToast(stems.mixError ?? 'Something went wrong');
        setMixes([]);
      }
    } finally {
      setMixesLoading(false);
    }
  }, [selectedAlbum, selectedTrack, stems.mixError, location.pathname, location.search, navigate]);

  useEffect(() => {
    setMixes([]);
    if (!selectedAlbum || !selectedTrack) {
      setMyMixesOpen(false);
    }
  }, [selectedAlbum?.albumId, selectedTrack?.id]);

  useEffect(() => {
    if (!myMixesOpen || !selectedAlbum || !selectedTrack) return;
    void loadTrackMixes();
  }, [myMixesOpen, selectedAlbum?.albumId, selectedTrack?.id, loadTrackMixes]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
  }, []);

  // При переходе на уровень треков/микшера подтягиваем секцию в зону видимости.
  useEffect(() => {
    if (view === 'albums') return;
    sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [view]);

  // Shared-ссылка: загружаем пресет (read-only) и переключаем артиста.
  useEffect(() => {
    if (!mixId) {
      setSharedMix(null);
      setSharedMixFetchState('idle');
      setSharedMixApplyError(false);
      sharedAppliedRef.current = false;
      return;
    }
    let cancelled = false;
    setSharedMixFetchState('loading');
    setSharedMixApplyError(false);
    getSharedMix(mixId)
      .then((mix) => {
        if (cancelled) return;
        sharedAppliedRef.current = false;
        setSharedMix(mix);
        setSharedMixFetchState('ok');
        dispatch(setPublicArtistSlug(mix.artistSlug || null));

        const slug = mix.artistSlug?.trim();
        if (slug) {
          const currentArtist = new URLSearchParams(window.location.search).get('artist')?.trim();
          if (currentArtist !== slug) {
            navigate(withPublicArtistQuery(window.location.pathname, slug), { replace: true });
          }
        }
      })
      .catch((error) => {
        console.error('[stems] shared mix load failed', error);
        if (!cancelled) {
          setSharedMix(null);
          setSharedMixFetchState('error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mixId, dispatch, navigate, sharedMixFetchGeneration]);

  const retrySharedMixFetch = useCallback(() => {
    sharedAppliedRef.current = false;
    setSharedMixApplyError(false);
    setSharedMixFetchGeneration((n) => n + 1);
  }, []);

  const retrySharedMixApply = useCallback(() => {
    if (!sharedMix) return;
    sharedAppliedRef.current = false;
    setSharedMixApplyError(false);
    void loadAlbumTracks(sharedMix.albumId, { force: true }).then((loaded) => {
      if (!loaded) {
        setSharedMixApplyError(true);
        return;
      }
      const track = loaded.tracks.find((t) => t.id === sharedMix.trackId);
      if (!track || track.locked) {
        setSharedMixApplyError(true);
        return;
      }
      sharedAppliedRef.current = true;
      selectAlbum(loaded.albumId);
      selectTrack(track.id);
    });
  }, [loadAlbumTracks, selectAlbum, selectTrack, sharedMix]);

  // Shared mix: load AlbumDetails + stems for the target album, then drill in.
  useEffect(() => {
    if (!sharedMix || sharedAppliedRef.current || sharedMixFetchState !== 'ok') return;
    const albumShell = albums.find((a) => a.albumId === sharedMix.albumId);
    if (!albumShell) return;

    let cancelled = false;
    setSharedMixApplyError(false);
    void (async () => {
      const loaded = await loadAlbumTracks(sharedMix.albumId, { force: true });
      if (cancelled) return;
      if (!loaded) {
        setSharedMixApplyError(true);
        return;
      }
      const track = loaded.tracks.find((t) => t.id === sharedMix.trackId);
      if (!track || track.locked) {
        setSharedMixApplyError(true);
        return;
      }
      sharedAppliedRef.current = true;
      selectAlbum(loaded.albumId);
      selectTrack(track.id);
    })();

    return () => {
      cancelled = true;
    };
  }, [sharedMix, albums, loadAlbumTracks, selectAlbum, selectTrack, sharedMixFetchState]);

  const isSharedTrack =
    Boolean(sharedMix) && view === 'mixer' && selectedTrack?.id === sharedMix?.trackId;

  const sharedLabel = stems.sharedMix ?? 'Shared Mix';
  const sharedByTemplate = stems.sharedMixBy ?? 'Created by {author}';
  const sharedNote = isSharedTrack
    ? sharedMix?.authorName
      ? `${sharedLabel} • ${sharedByTemplate.replace('{author}', sharedMix.authorName)}`
      : sharedLabel
    : null;

  const initialMix = isSharedTrack ? sharedMix?.settings : undefined;

  // ── Handlers ──────────────────────────────────────────────────────
  const handleSaveClick = () => {
    if (!requireAuth()) return;
    setSaveOpen(true);
  };

  const handleSave = async (name: string) => {
    if (!selectedAlbum || !selectedTrack) return;
    setSaving(true);
    try {
      await createMix({
        albumId: selectedAlbum.albumId,
        trackId: selectedTrack.id,
        name,
        trackTitle: selectedTrack.title,
        albumTitle: selectedAlbum.title,
        artistSlug: publicArtistSlug,
        settings: panelRef.current?.getMixSettings() ?? [],
      });
      setSaveOpen(false);
      showToast(stems.mixSaved ?? 'Mix saved');
    } catch (error) {
      const apiError = error as SavedMixApiError;
      if (apiError?.code === 'UNAUTHORIZED') {
        setSaveOpen(false);
        requireAuth();
      } else {
        console.error('[stems] save mix failed', error);
        showToast(stems.mixError ?? 'Something went wrong');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleMyMixesClick = () => {
    if (!requireAuth()) return;
    if (!selectedAlbum || !selectedTrack) return;
    setMyMixesOpen(true);
  };

  const handleApply = (mix: SavedMix) => {
    if (!selectedAlbum || !selectedTrack) return;
    if (mix.albumId !== selectedAlbum.albumId || mix.trackId !== selectedTrack.id) return;
    panelRef.current?.applyMix(mix.settings);
    setMyMixesOpen(false);
    showToast(stems.mixApplied ?? 'Mix applied');
  };

  const handleCopyLink = async (mix: SavedMix) => {
    const url = buildPublicSiteUrl(buildSharedMixPagePath(lang, mix.id));
    try {
      await navigator.clipboard.writeText(url);
      showToast(stems.linkCopied ?? 'Link copied');
    } catch (error) {
      console.error('[stems] copy link failed', error);
      showToast(stems.mixError ?? 'Something went wrong');
    }
  };

  const handleDeleteMix = async (mix: SavedMix) => {
    setBusyMixId(mix.id);
    try {
      await deleteMix(mix.id);
      setMixes((prev) => prev.filter((m) => m.id !== mix.id));
    } catch (error) {
      console.error('[stems] delete mix failed', error);
      showToast(stems.mixError ?? 'Something went wrong');
      throw error;
    } finally {
      setBusyMixId(null);
    }
  };

  const saveModalLabels = {
    title: stems.saveMixTitle ?? 'Save mix',
    nameLabel: stems.saveMixName ?? 'Name (optional)',
    namePlaceholder: stems.saveMixNamePlaceholder ?? selectedTrack?.title ?? '',
    save: stems.saveMix ?? 'Save mix',
    saving: stems.saving ?? 'Saving…',
    close: stems.close ?? 'Close',
  };

  const dashboard = (ui?.dashboard ?? {}) as Record<string, string>;

  const openMixerPath = buildLocalizedPublicPathWithArtist(lang, '/stems', artistSlug);
  const sharedMixLoadErrorText = stems.sharedMixLoadError ?? 'Could not open this shared mix';
  const sharedMixApplyErrorText =
    stems.sharedMixApplyError ?? 'Could not load the track for this shared mix';
  const tracksLoadErrorText = stems.tracksLoadError ?? 'Could not load tracks';
  const backToMixerLabel = stems.backToMixer ?? 'Open Mixer';

  const trackDeepLinkReady =
    trackDeepLink != null && view === 'mixer' && selectedTrack?.id === trackDeepLink.trackId;
  const showTrackDeepLinkShell =
    trackDeepLink != null && view === 'mixer' && !trackDeepLinkReady && !deepLinkBrowseFallback;
  const suppressBrowseMixerUi = showTrackDeepLinkShell;

  const handleBackToTracks = useCallback(() => {
    setDeepLinkBrowseFallback(true);
    backToTracks();
  }, [backToTracks]);

  const handleBackToAlbums = useCallback(() => {
    setDeepLinkBrowseFallback(true);
    backToAlbums();
  }, [backToAlbums]);

  const selectedAlbumBackMeta =
    selectedAlbum != null
      ? [
          selectedAlbum.year,
          selectedAlbum.tracksStatus === 'loaded'
            ? pluralizeTracks(selectedAlbum.tracks.length, lang, trackCountLabels)
            : pluralizeTracks(
                selectedAlbum.listedTrackCount > 0
                  ? selectedAlbum.listedTrackCount
                  : selectedAlbum.tracks.length,
                lang,
                trackCountLabels
              ),
        ]
          .filter(Boolean)
          .join(' · ')
      : '';

  const showMixerPageHead =
    view === 'mixer' && Boolean(selectedAlbum && selectedTrack) && !suppressBrowseMixerUi;

  const mixerSaveActions = (
    <>
      <DashboardButton variant="outline" onClick={handleSaveClick}>
        <SaveIcon {...dashboardActionIconProps({ size: 16 })} />
        <span>{stems.saveMix ?? 'Save mix'}</span>
      </DashboardButton>
      <DashboardButton variant="outline" onClick={handleMyMixesClick}>
        <ListIcon {...dashboardActionIconProps({ size: 16 })} />
        <span>{stems.myMixes ?? 'My mixes'}</span>
      </DashboardButton>
    </>
  );

  const mixerContextNav = suppressBrowseMixerUi ? null : view === 'albums' ? (
    <ContextNav mode="artist-only" artistName={siteArtistName} artistTo={artistHubPath} />
  ) : view === 'tracks' && selectedAlbum ? (
    <MixerBackNav onBack={handleBackToAlbums} ariaLabel={selectAlbumHint || pageTitle}>
      <span className="mixer-back__title">{selectedAlbum.title}</span>
      {selectedAlbumBackMeta ? (
        <span className="mixer-back__meta">{selectedAlbumBackMeta}</span>
      ) : null}
    </MixerBackNav>
  ) : view === 'mixer' && selectedAlbum && selectedTrack ? (
    <MixerBackNav onBack={handleBackToTracks} ariaLabel={pageTitle}>
      <span className="mixer-back__title">{selectedTrack.title}</span>
      <span className="mixer-back__meta">
        {[selectedAlbum.title, formatTrackDuration(selectedTrack.duration)]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </MixerBackNav>
  ) : null;

  const myMixesLabels = {
    title: stems.myMixes ?? 'My mixes',
    empty: stems.noMixes ?? 'No saved mixes yet',
    loadMix: stems.loadMix ?? 'Load mix',
    delete: stems.delete ?? 'Delete',
    cancel: stems.cancel ?? 'Cancel',
    copyLink: stems.copyLink ?? 'Copy link',
    close: stems.close ?? 'Close',
    deleteConfirm: stems.deleteMixConfirm ?? 'Delete this mix?',
    deleteDescription:
      lang === 'ru'
        ? '«{name}» будет удалён без возможности восстановления.'
        : '"{name}" will be permanently deleted.',
    deleteIrreversible: dashboard.confirmActionIrreversible ?? 'This action cannot be undone.',
  };

  if (mixId && sharedMixFetchState === 'loading') {
    return (
      <section className="stems-page main-background" aria-label="Блок c миксером">
        <StemsPlaygroundSeoHelmet
          title={pageTitle}
          description={seoDescription}
          canonical={canonical}
          hreflang={hreflang}
        />
        <div className="wrapper">
          <ContextNav mode="artist-only" artistName={siteArtistName} artistTo={artistHubPath} />
          <h2>{pageTitle}</h2>
          <div className="mixer">
            <MixerAlbumListSkeleton />
          </div>
        </div>
      </section>
    );
  }

  if (mixId && sharedMixFetchState === 'error') {
    return (
      <section className="stems-page main-background" aria-label="Блок c миксером">
        <StemsPlaygroundSeoHelmet
          title={pageTitle}
          description={seoDescription}
          canonical={canonical}
          hreflang={hreflang}
        />
        <div className="wrapper">
          <ContextNav mode="artist-only" artistName={siteArtistName} artistTo={artistHubPath} />
          <h2>{pageTitle}</h2>
          <div className="mixer-level__error" role="alert">
            <p className="mixer-level__error-text">{sharedMixLoadErrorText}</p>
            <div className="mixer-level__error-actions">
              <DashboardButton variant="primary" onClick={retrySharedMixFetch}>
                {playerLabels.retry}
              </DashboardButton>
              <DashboardButton variant="outline" onClick={() => navigate(openMixerPath)}>
                {backToMixerLabel}
              </DashboardButton>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (mixId && sharedMixApplyError) {
    return (
      <section className="stems-page main-background" aria-label="Блок c миксером">
        <StemsPlaygroundSeoHelmet
          title={pageTitle}
          description={seoDescription}
          canonical={canonical}
          hreflang={hreflang}
        />
        <div className="wrapper">
          <ContextNav mode="artist-only" artistName={siteArtistName} artistTo={artistHubPath} />
          <h2>{pageTitle}</h2>
          <div className="mixer-level__error" role="alert">
            <p className="mixer-level__error-text">{sharedMixApplyErrorText}</p>
            <div className="mixer-level__error-actions">
              <DashboardButton variant="primary" onClick={retrySharedMixApply}>
                {playerLabels.retry}
              </DashboardButton>
              <DashboardButton variant="outline" onClick={() => navigate(openMixerPath)}>
                {backToMixerLabel}
              </DashboardButton>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (showEmptyCatalogResolving) {
    return (
      <section className="stems-page main-background" aria-label="Блок c миксером">
        <StemsPlaygroundSeoHelmet
          title={pageTitle}
          description={seoDescription}
          canonical={canonical}
          hreflang={hreflang}
        />
        <div className="wrapper">
          {!showTrackDeepLinkShell ? (
            <ContextNav mode="artist-only" artistName={siteArtistName} artistTo={artistHubPath} />
          ) : null}
          <h2>{pageTitle}</h2>
          <div className="mixer">
            {showTrackDeepLinkShell ? <MixerPlayerPanelSkeleton /> : <MixerAlbumListSkeleton />}
          </div>
        </div>
      </section>
    );
  }

  if (showOwnerEmptyCatalog) {
    return (
      <section className="stems-page main-background" aria-label="Блок c миксером">
        <StemsPlaygroundSeoHelmet
          title={pageTitle}
          description={seoDescription}
          canonical={canonical}
          hreflang={hreflang}
        />
        <div className="wrapper">
          <ContextNav mode="artist-only" artistName={siteArtistName} artistTo={artistHubPath} />
          <h2>{pageTitle}</h2>
          <StemsPlaygroundOwnerEmptyState ui={ui} dashboardAlbums={dashboardAlbums} />
        </div>
      </section>
    );
  }

  if (showVisitorEmptyCatalog) {
    return (
      <section
        className="stems-page stems-page--visitor-empty main-background"
        aria-label={stems.emptyTitle ?? pageTitle}
      >
        <StemsPlaygroundSeoHelmet
          title={pageTitle}
          description={seoDescription}
          canonical={canonical}
          hreflang={hreflang}
        />
        <div className="wrapper">
          <StemsPlaygroundVisitorEmptyState
            ui={ui}
            artistSlug={artistSlug}
            artistHubPath={artistHubPath}
          />
        </div>
      </section>
    );
  }

  return (
    <section className="stems-page main-background" aria-label="Блок c миксером" ref={sectionRef}>
      <StemsPlaygroundSeoHelmet
        title={pageTitle}
        description={seoDescription}
        canonical={canonical}
        hreflang={hreflang}
      />

      <div className="wrapper">
        {mixerContextNav}

        {showMixerPageHead ? (
          <div className="mixer-page-head">
            <h2 className="mixer-page-head__title">{pageTitle}</h2>
            <div className="mixer-page-head__actions">{mixerSaveActions}</div>
          </div>
        ) : (
          <h2>{pageTitle}</h2>
        )}

        <div className="mixer">
          {showTrackDeepLinkShell ? <MixerPlayerPanelSkeleton /> : null}

          {view === 'albums' && !suppressBrowseMixerUi && (
            <>
              <MixerAlbumList
                albums={albums}
                loading={loading}
                lang={lang}
                trackCountLabels={trackCountLabels}
                emptyLabel={noAlbumsLabel}
                onSelectAlbum={handleSelectAlbum}
              />
            </>
          )}

          {view === 'tracks' && !suppressBrowseMixerUi && selectedAlbum && (
            <>
              {tracksLoadingAlbumId === selectedAlbum.albumId ||
              selectedAlbum.tracksStatus === 'loading' ||
              selectedAlbum.tracksStatus === 'idle' ? (
                <MixerTrackListSkeleton
                  count={selectedAlbum.listedTrackCount > 0 ? selectedAlbum.listedTrackCount : 3}
                />
              ) : selectedAlbum.tracksStatus === 'failed' ? (
                <div className="mixer-level__error" role="alert">
                  <p className="mixer-level__error-text">{tracksLoadErrorText}</p>
                  <DashboardButton
                    variant="primary"
                    onClick={() => void loadAlbumTracks(selectedAlbum.albumId, { force: true })}
                  >
                    {playerLabels.retry}
                  </DashboardButton>
                </div>
              ) : selectedAlbum.tracks.length === 0 ? (
                <p className="mixer-level__hint">{noAlbumsLabel || stems.emptyTitle}</p>
              ) : (
                <MixerTrackList tracks={selectedAlbum.tracks} onSelectTrack={handleSelectTrack} />
              )}
            </>
          )}

          {view === 'mixer' && selectedAlbum && selectedTrack && (
            <MixerPlayerPanel
              key={selectedTrack.id}
              ref={panelRef}
              track={selectedTrack}
              labels={playerLabels}
              initialMix={initialMix}
              sharedNote={sharedNote}
            />
          )}
        </div>
      </div>

      <SaveMixModal
        isOpen={saveOpen}
        busy={saving}
        labels={saveModalLabels}
        onClose={() => {
          if (!saving) setSaveOpen(false);
        }}
        onSave={handleSave}
      />

      <MyMixesModal
        isOpen={myMixesOpen}
        mixes={mixes}
        loading={mixesLoading}
        deletingId={busyMixId}
        locale={lang === 'ru' ? 'ru-RU' : 'en-US'}
        labels={myMixesLabels}
        onClose={() => setMyMixesOpen(false)}
        onApply={handleApply}
        onDeleteConfirm={handleDeleteMix}
        onCopyLink={handleCopyLink}
      />
    </section>
  );
}
