// Using interfaces with extends can often be more performant for the compiler
// than type aliases with intersections

import type { MutableRefObject } from 'react';
import type { Track } from '@entities/track/model/types';
import type { SupportedLang } from '@shared/model/lang';
import type { TrackLyricsBundle } from '@shared/lib/lyrics/types';
import type { TrackVisibility } from '@shared/lib/tracks/trackVisibility';
import type { AlbumAdditionalContentMeta } from '@shared/lib/albums/albumAdditionalContent';

export interface NavigationProps {
  /**  Открывает/закрывает Popup */
  onToggle?: (e: React.MouseEvent<HTMLElement>) => void;
}

export interface HamburgerProps extends NavigationProps {
  /** Overrides default open/close menu text for screen readers (e.g. player close). */
  accessibleName?: string;
  /** Отвечает за состояние Popup (открыт/закрыт) */
  isActive: boolean;
  /**
   * `floating` — фиксация поверх страницы (плеер, модальные диалоги).
   * `inline` — как обычный элемент в строке шапки (мобильное меню).
   */
  variant?: 'floating' | 'inline';
  /** CSS свойство */
  zIndex?: string;
  bgColor?: string;
  onClose?: () => void; // Новый пропс
  className?: string;
  /**
   * Инлайн-гамбургер в шапке: при открытом `dialog.showModal()` шапка оказывается под top layer —
   * включают «призрак-кнопку» (слот занят, но клики и экран недоступны); рабочая кнопка дублируется внутри `<dialog>`.
   */
  behindDialogOverlap?: boolean;
}

export interface PopupProps extends HamburgerProps {
  children: React.ReactNode;
  'aria-labelledby'?: string;
  /** Блокирует закрытие по Escape (событие cancel у нативного dialog). */
  closeBlocked?: boolean;
  /**
   * Перехват Escape / light-dismiss: preventDefault + callback вместо нативного close.
   * Кнопки внутри dialog должны вызывать `usePopup().requestClose()` после своих проверок.
   */
  onCancelRequest?: () => void;
  /** Optional ref populated with `requestClose` for parents that render `<Popup>`. */
  requestCloseRef?: MutableRefObject<(() => void) | null>;
  /** Shared public-site modal backdrop (`--public-modal-backdrop-*`). */
  publicBackdrop?: boolean;
  /** При открытии dialog фокусировать нейтральный sentinel (по умолчанию true). */
  autoFocusFirstElement?: boolean;
  /** CSS selector for the initial focus target when autoFocusFirstElement is true. Defaults to `.popup__focus-sentinel`. */
  initialFocusSelector?: string;
}

/**
 * Dashboard editable album (fat `/api/albums` owner payload).
 * Not a public catalog model — see CatalogAlbum / AlbumDetails / Player*.
 */

/** Переводимые поля альбома (`translations.ru` / `translations.en`). Название альбома — только на корне `AlbumEditable.album`. */
export interface IAlbumTranslationsLocale {
  fullName: string;
  description: string;
  details: detailsProps[];
  /** Кредиты обложки — только для этой локали (не в общем `release`). */
  photographer?: string;
  photographerURL?: string;
  designer?: string;
  designerURL?: string;
  /** Благодарности (кредиты альбома) — только для этой локали. */
  acknowledgments?: string;
}

export type IAlbumTranslations = Partial<Record<SupportedLang, IAlbumTranslationsLocale>>;

export interface AlbumEditable {
  userId?: string;
  /** Первичный ключ `albums.id` (UUID), если пришёл из API — для ЮKassa и create-payment. */
  dbAlbumId?: string;
  /** Идентификатор альбома */
  albumId?: string;
  /** Display name resolved from album owner's profile (site_name). Populated by API. */
  artistDisplayName?: string;
  /**
   * Название альбома — одно на альбом (все языки). Запись на корне API/БД, не в translations.
   */
  album: string;
  /** Полное имя для отображения; запись — в `translations[lang].fullName`. */
  fullName: string;
  /** Описание; запись — в `translations[lang].description`. */
  description: string;
  /** Обложка альбома (имя файла без расширения и суффикса размера) */
  cover?: string;
  /** Обратная сторона обложки (storage base name). Пока только для админки. */
  backCover?: string;
  /** Палитра лицевой обложки для плеера (из JSONB `cover` или API). */
  playerBackground?: import('@shared/lib/imageColor/albumCoverPlayerBackground').AlbumCoverPlayerBackground;

  /** Альбом опубликован (одноразовое действие; синхронизируется по всем lang в БД). */
  isPublished?: boolean;

  /** Видимость на странице артиста после публикации (синхронизируется по всем lang в БД). */
  isPublic?: boolean;

  /** Админ временно скрыл альбом (авторское право); артист не меняет публикацию из кабинета. */
  copyrightRestricted?: boolean;

  /** Есть неопубликованные правки после публикации (как у статей). */
  hasDraftChanges?: boolean;

  /** Релиз альбома (единый JSON на альбом: дата, UPC, продажи, `genreCodes`, `tags` и т.д.) */
  release: Record<string, unknown>;
  /** URL музыкальных агрегаторов */
  buttons: {
    [key: string]: string;
  };
  /** Дополнительная информация; каноническая запись блоков — в `translations[lang].details`. */
  details: detailsProps[];
  /** Переводы альбома. Создание/обновление через API — только в `translations[lang]`. */
  translations?: IAlbumTranslations;
  /** Треки */
  tracks: TracksProps[];
  /** Optional ZIP archive (photos, booklet, etc.) — one per album. */
  additionalContent?: AlbumAdditionalContentMeta | null;
}

export interface WrapperAlbumCoverProps {
  /** Идентификатор альбома */
  albumId?: string;
  /** Название группы и название альбома */
  album: string;
  children: React.ReactElement;
  /** Год релиза альбома */
  date: string;
}

export interface detailsProps {
  id: number;
  title: string;
  content: Array<
    | string
    | { id?: string; text: string | string[]; link?: string }
    | {
        id?: string;
        dateFrom?: string;
        dateTo?: string;
        studioText?: string;
        city?: string;
        url?: string | null;
      }
  >;
}

/**
 * Интерфейс для синхронизированной строки текста с тайм-кодами.
 * Используется для karaoke-style отображения текста песни.
 */
export interface SyncedLyricsLine {
  /** Текст строки (или слова, если синхронизация по словам) */
  text: string;
  /** Время начала строки в секундах */
  startTime: number;
  /** Время окончания строки в секундах (опционально) */
  endTime?: number;
}

/** Переводимые поля трека внутри альбома (текст песни и синхронизация — на корне трека). */
export interface IAlbumTrackTranslationsLocale {
  title: string;
  authorship?: string;
}

export type IAlbumTrackTranslations = Partial<Record<SupportedLang, IAlbumTrackTranslationsLocale>>;

/** Трек в составе альбома: базовые поля сущности `Track` плюс тексты и метаданные воспроизведения. */
export interface TracksProps extends Track {
  /** Единый текст песни (не зависит от языка UI). */
  content: string;
  /** Канонический bundle текста и синхронизации. */
  lyrics?: TrackLyricsBundle;
  /** Текст авторства (автоматически добавляется в конец синхронизированных текстов) */
  authorship?: string;
  /** Длительность трека в секундах */
  duration: number;
  /** Переводы названия и текстов трека (`translations.ru` / `translations.en`). */
  translations?: IAlbumTrackTranslations;
  /** Уровень доступа на сайте (после сохранения в БД и в ответах GET). */
  visibility?: 'public' | 'subscribers_only' | 'hidden';
  /** Плеер не должен играть трек без покупки (публичный API). */
  playbackLocked?: boolean;
  /** Доступ к стемам в Mixer (независимо от visibility). */
  stemsVisibility?: 'public' | 'subscribers_only' | 'hidden';
  /** Технические характеристики аудио (извлечены при загрузке файла). */
  audioContainer?: string | null;
  audioCodec?: string | null;
  /** Битрейт в бит/с */
  audioBitrate?: number | null;
  /** Частота дискретизации в Гц */
  audioSampleRate?: number | null;
  audioBitDepth?: number | null;
  audioChannels?: number | null;
  /** Длительность из probe (секунды); может дополнять `duration`. */
  audioDuration?: number | null;
  /** Размер исходного файла в байтах. */
  audioFileSize?: number | null;
}

export interface CoverProps {
  img: string;
  userId?: string;
  fullName: string;
  size?: number;
  densities?: Array<1 | 2 | 3>;
  sizes?: string;
  /** Default `proxy` — direct Supabase CDN is opt-in for display-only contexts. */
  imageSource?: 'proxy' | 'cdn';
  /** Default `lazy`. Use `eager` only for above-the-fold LCP cover. */
  loading?: 'lazy' | 'eager';
  /** React maps to `fetchpriority`; use `high` for the first visible cover only. */
  fetchPriority?: 'high' | 'low' | 'auto';
}

export interface String {
  [key: string]: string;
}

/** Переводимые поля статьи (`translations.ru` / `translations.en`). */
export interface IArticleTranslationsLocale {
  nameArticle: string;
  description: string;
  details: ArticledetailsProps[];
}

export type IArticleTranslations = Partial<Record<SupportedLang, IArticleTranslationsLocale>>;

export type IArticles = {
  id?: string;
  userId?: string;
  articleId: string;
  /** Заголовок для UI; каноническая запись — в `translations[lang].nameArticle`. */
  nameArticle: string;
  img: string;
  date: string;
  details: ArticledetailsProps[];
  description: string;
  isDraft?: boolean;
  /** У опубликованной статьи есть несохранённые в live-версию правки. */
  hasDraftChanges?: boolean;
  /** Доступ к статье на сайте (как у треков). */
  visibility?: TrackVisibility;
  /** Публичный API: контент скрыт до покупки альбома артиста (как playbackLocked у треков). */
  articleLocked?: boolean;
  /** Переводы статьи. Создание/обновление через API — только в `translations[lang]`. */
  translations?: IArticleTranslations;
  /** Внутренняя метка для merge по свежести строки (ответ API). */
  updatedAt?: string;
  /** Язык строки в одноязычном ответе (POST и т.д.). */
  lang?: string;
};

export interface CarouselImageItem {
  imageKey: string;
  caption?: string;
  /** Intrinsic px size captured on upload — reserves article layout while the image loads. */
  width?: number;
  height?: number;
}

export interface ArticledetailsProps {
  id?: number; // опционально, может отсутствовать в новой структуре
  /** Stable editor block id for list/reorder/delete sync within article details. */
  blockId?: string;
  /** Block type for round-trip between editor blocks and persisted details rows. */
  blockKind?:
    | 'paragraph'
    | 'title'
    | 'subtitle'
    | 'quote'
    | 'list'
    | 'divider'
    | 'image'
    | 'carousel';
  userId?: string;
  type?: 'text' | 'image' | 'carousel'; // тип блока
  title?: string;
  img?: string; // для одиночного изображения
  /** Intrinsic px size for `img` when not using `images[]`. */
  imgWidth?: number;
  imgHeight?: number;
  /** Карусель: объекты с ключом изображения и опциональной подписью. */
  images?: CarouselImageItem[];
  subtitle?: string;
  content?: string | Array<string | { id: string; text: string }>;
  /** Подпись к одиночному изображению или карусели. */
  caption?: string;
}

export interface ArticleProps {
  userId?: string;
  articleId: string;
  img: string;
  nameArticle: string;
  date: string;
  visibility?: TrackVisibility;
  articleLocked?: boolean;
}

/** Подписи меню видимости трека в списке треков альбома (кабинет). */
export interface DashboardTrackVisibilityLabels {
  public: { title: string; description: string };
  subscribersOnly: { title: string; description: string };
  hidden: { title: string; description: string };
}

export interface IInterface {
  menu: {
    [key: string]: string;
  };
  buttons: {
    [key: string]: string;
  };
  titles: {
    [key: string]: string;
  };
  links?: {
    [key: string]: string;
  };
  search?: {
    noResultsTitle: string;
    noResultsDescription: string;
    clearSearch?: string;
    artistsPlaceholder?: string;
    helpPlaceholder?: string;
  };
  help?: {
    categoryEmptyTitle: string;
    categoryEmptyDescription: string;
  };
  stems?: {
    [key: string]: string;
  };
  listenerWelcome?: {
    welcomePrefix: string;
    siteName: string;
    subtitle: string;
    featureFollow: string;
    featurePurchase: string;
    featureRead: string;
    featureArchive: string;
    startExploring: string;
    close: string;
  };
  consent?: {
    bannerAriaLabel: string;
    bannerTitle: string;
    bannerDescription: string;
    accept: string;
    decline: string;
    privacyLink: string;
  };
  /** Комментарии на публичной странице альбома */
  albumComments?: {
    teaserLeaveComment: string;
    teaserNoComments: string;
    teaserCount: string;
    teaserOpenAria: string;
    modalTitle: string;
    modalCount: string;
    emptyTitle: string;
    emptyHint: string;
    loadError: string;
    retry: string;
    showMore: string;
    reportThanks: string;
    composerPlaceholder: string;
    artistBadge: string;
    reply: string;
    cancel: string;
    edited: string;
    deleted: string;
    like: string;
    menu: string;
    edit: string;
    delete: string;
    report: string;
    save: string;
    replyPlaceholder: string;
    replyingTo: string;
    showRepliesOne: string;
    showRepliesFew: string;
    showRepliesMany: string;
    hideReplies: string;
  };
  /** Публичная форма жалобы на нарушение авторских прав */
  copyrightReport?: {
    pageTitle: string;
    intro: string;
    albumLink: string;
    contentLabel: string;
    contentTypeAlbum: string;
    contentTypeTrack: string;
    openContent: string;
    nameLabel: string;
    emailLabel: string;
    roleLegend: string;
    roleOwner: string;
    roleRep: string;
    roleOther: string;
    descriptionLabel: string;
    descriptionPlaceholder: string;
    /** Shown under description field: minimum length requirement */
    descriptionMinHint: string;
    /** When non-empty but below minimum; use {{count}} for characters still needed */
    descriptionTooShortHint: string;
    descriptionTooLongHint: string;
    /** Character counter; {{current}} and {{max}} */
    descriptionCounter: string;
    attachmentsLabel: string;
    attachmentsDropHint: string;
    attachmentsTypesHint: string;
    attachmentsRemove: string;
    attachmentsErrorType: string;
    attachmentsErrorSize: string;
    attachmentsErrorDuplicate: string;
    attachmentsUploadingLead: string;
    attachmentsUploadingProgress: string;
    attachmentsUploadError: string;
    attachmentsUploadRetry: string;
    confirmLabel: string;
    submit: string;
    submitting: string;
    cancel: string;
    close: string;
    loading: string;
    successTitle: string;
    successBody: string;
    successClose: string;
    backToAlbum: string;
    errors: {
      missingParams: string;
      notFound: string;
      generic: string;
      submit: string;
    };
  };
  /** Админка: список жалоб */
  adminCopyrightClaims?: {
    pageTitle: string;
    listSubtitle: string;
    filterAll: string;
    filterNew: string;
    filterUnderReview: string;
    filterResolved: string;
    filterRejected: string;
    newCount: string;
    empty: string;
    claimantPrefix: string;
    statusNew: string;
    statusUnderReview: string;
    statusResolved: string;
    statusRejected: string;
    openContent: string;
    loadError: string;
    detailTitle: string;
    statusLabel: string;
    reportedSection: string;
    claimantSection: string;
    emailLabel: string;
    typeLabel: string;
    descriptionLabel: string;
    attachmentsSection: string;
    submittedLabel: string;
    backToList: string;
    notFound: string;
    actionsTitle: string;
    startReview: string;
    temporarilyHideAlbum: string;
    restoreAlbumPublication: string;
    albumRestrictedHint: string;
    resolveClaim: string;
    rejectClaim: string;
    actionError: string;
    internalNoteTitle: string;
    internalNoteHint: string;
    saveNote: string;
    savingNote: string;
    activityTitle: string;
    auditSubmitted: string;
    auditStatusChanged: string;
    auditNoteUpdated: string;
    auditAlbumRestricted: string;
    auditAlbumReleased: string;
  };
  /** Админка: внутренние уведомления */
  adminPanelNotifications?: {
    pageTitle: string;
    navNotifications: string;
    bellAriaLabel: string;
    loadError: string;
    empty: string;
    unreadSummary: string;
    copyrightClaimTitle: string;
    copyrightClaimBody: string;
  };
  player?: {
    previousTrack: string;
    play: string;
    pause: string;
    nextTrack: string;
    openFullPlayer: string;
    closePlayer: string;
    openMixer?: string;
    contextMenu?: {
      goToAlbum?: string;
      goToArtist?: string;
      openMixer?: string;
      addToCollection?: string;
      hideMiniPlayer?: string;
      menuLabel?: string;
    };
  };
  artistOnboarding?: {
    welcomeGreeting: string;
    heroHeadline: string;
    heroHeadlineAccent: string;
    heroSubtext: string;
    primaryCta: string;
    features: {
      article: { title: string; description: string };
      earning: { title: string; description: string };
      mixer: { title: string; description: string };
      profile: { title: string; description: string };
    };
  };
  artistPageUnderConstruction?: {
    title: string;
    visitorSubtitle?: string;
    visitorCta?: string;
  };
  artistPageBuilder?: {
    hero: {
      imageTitle: string;
      uploadImage: string;
    };
    payment: { text: string; cta: string };
    albums: { title: string; text: string; cta: string };
    articles: { title: string; text: string; cta: string };
    about: { title: string; text: string; cta: string };
    social: { title: string; text?: string; cta: string };
    managerContacts?: { title: string; text: string; cta: string };
  };
  artistContactManager?: {
    linkLabel: string;
    title: string;
    description: string;
    telegram: string;
    email: string;
    emailCopied: string;
    openTelegram: string;
    copyEmail: string;
  };
  /** Кнопка входа/регистрации в шапке; ссылка в кабинет по аватару */
  header?: {
    signIn: string;
    goToHome?: string;
    openProfile: string;
    notifications?: {
      bellAriaLabel: string;
      title: string;
      pageTitle?: string;
      empty: string;
      pageEmpty?: string;
      newCommentTitle: string;
      newCommentReplyTitle?: string;
      toAlbum: string;
      newLikeTitle?: string;
      likedYourCommentOnAlbum?: string;
      newCollectionAddTitle?: string;
      newCollectionAddBody?: string;
      newCollectionAddByArtistBody?: string;
      newAlbumPurchaseTitle?: string;
      newAlbumPurchaseBody?: string;
      newCollectionGiftReceivedTitle?: string;
      newCollectionGiftReceivedBody?: string;
      newCollectionExchangeReceivedTitle?: string;
      newCollectionExchangeReceivedBody?: string;
      viewAll?: string;
      loadMore?: string;
      loadError?: string;
    };
    avatarMenu?: {
      dashboard: string;
      myArtistPage?: string;
      upgradePlan: string;
      choosePlan?: string;
      premiumActive?: string;
      manageSubscription?: string;
      logOut: string;
    };
    contactManager?: {
      ariaLabel: string;
    };
  };
  /** Модалка регистрации / входа (публичный сайт) */
  auth?: {
    validation?: {
      requiredEmail: string;
      requiredPassword: string;
      requiredConfirmPassword: string;
      passwordsMismatch: string;
      passwordMinLength: string;
    };
    login?: {
      title: string;
      emailLabel: string;
      passwordLabel: string;
      submit: string;
      submitting: string;
      noAccount: string;
      signUp: string;
      forgotPassword?: string;
    };
    sessionExpired?: {
      expired: string;
      invalid: string;
    };
    forgotPassword?: {
      title: string;
      body: string;
      emailLabel: string;
      submit: string;
      submitting: string;
      backToLogin: string;
      sentTitle: string;
      sentBody: string;
      sentBackToLogin: string;
      genericError: string;
    };
    resetPassword?: {
      title: string;
      body: string;
      newPasswordLabel: string;
      newPasswordPlaceholder?: string;
      confirmPasswordLabel: string;
      confirmPasswordPlaceholder?: string;
      submit: string;
      submitting: string;
      successTitle: string;
      successBody: string;
      backToLogin: string;
      goToLogin: string;
      showPassword: string;
      hidePassword: string;
      strength: {
        veryWeak: string;
        weak: string;
        fair: string;
        good: string;
        strong: string;
      };
      errors: {
        invalidLink: string;
        expiredLink: string;
        passwordTooShort: string;
        passwordsMismatch: string;
        passwordRequired: string;
        generic: string;
        rateLimited: string;
      };
    };
    register: {
      title: string;
      siteBandNameLabel: string;
      siteBandNamePlaceholder: string;
      siteBandNameRequired: string;
      emailLabel: string;
      passwordLabel: string;
      confirmPasswordLabel: string;
      submit: string;
      submitting: string;
      hasAccount: string;
      signIn: string;
      welcomeTitle?: string;
      welcomeSubtitle?: string;
    };
    emailVerification?: {
      verifyTitle: string;
      verifyBody: string;
      sendConfirmationEmail?: string;
      emailWillBeSentTo?: string;
      onboardingBodyAlbums?: string;
      onboardingBodyPosts?: string;
      onboardingBodyConcerts?: string;
      onboardingBodyMixer?: string;
      onboardingBodyPaymentSettings?: string;
      onboardingBodyContent?: string;
      resendEmail: string;
      changeEmail: string;
      continueLater: string;
      bannerText: string;
      bannerSubtitle: string;
      bannerResentSubtitle: string;
      successTitle: string;
      successBody: string;
      continue: string;
      continueToHome?: string;
      openDashboard?: string;
      openDashboardPrefix?: string;
      openDashboardLink?: string;
      expiredTitle: string;
      expiredBody: string;
      sendNewLink: string;
      backToLogin: string;
      changeEmailTitle: string;
      changeEmailBody: string;
      newEmailLabel: string;
      newEmailPlaceholder: string;
      sendVerificationEmail: string;
      cancel: string;
      back: string;
      restrictedHint: string;
      restrictedPremium?: string;
      restrictedUpload?: string;
      restrictedPaymentSettings?: string;
      restrictedPaymentSettingsHint?: string;
      restrictedMixer?: string;
      restrictedMixerHint?: string;
      emailRequired: string;
      emailInvalid: string;
      resendFailed: string;
      resendCooldown: string;
      resendRateLimited: string;
      verificationSentTitle: string;
      verificationSentBody: string;
      submitting: string;
      close: string;
    };
  };
  errors?: {
    [key: string]: string;
  };
  dashboard?: {
    tabs: {
      albums: string;
      posts: string;
      concerts?: string;
      paymentSettings: string;
      myPurchases?: string;
      mixer?: string;
      audience?: string;
      archive?: string;
      subscription?: string;
      socialLinks?: string;
    };
    socialLinks?: {
      title: string;
      subtitle: string;
      hint: string;
      platforms: {
        instagram: string;
        facebook: string;
        youtube: string;
        vk: string;
      };
      placeholders: {
        instagram: string;
        facebook: string;
        youtube: string;
        vk: string;
      };
    };
    managerContacts?: {
      title: string;
      hint?: string;
      fields: {
        email: string;
        telegram: string;
      };
      placeholders: {
        email: string;
        telegram: string;
      };
    };
    paymentSettings?: {
      loading: string;
      errorLabel: string;
      disconnect: string;
      disconnecting: string;
      connectButton: string;
      connect: string;
      connecting: string;
      fillAllFields: string;
      connectSuccess: string;
      disconnectSuccess: string;
      disconnectConfirm: string;
      helpArticleLink?: string;
      providers: Partial<
        Record<
          'yookassa' | 'stripe' | 'paypal',
          {
            tagline: string;
            description: string;
            details: string;
            instructionsIntro: string;
            instructionSteps: string[];
            registerLink: string;
            shopIdLabel: string;
            shopIdPlaceholder: string;
            shopIdHint: string;
            secretKeyLabel: string;
            secretKeyPlaceholder: string;
            secretKeyHint: string;
          }
        >
      >;
    };
    settings: string;
    audience?: {
      periodLabel?: string;
      periods?: {
        days7?: string;
        days30?: string;
        days90?: string;
      };
      metrics?: {
        listeners?: string;
        plays?: string;
        regularListeners?: string;
        inCollections?: string;
      };
      metricHints?: {
        listeners?: string;
        plays?: string;
        regularListeners?: string;
        inCollections?: string;
      };
      chartTitle?: string;
      chartEmpty?: string;
      topTracksTitle?: string;
      topTracksEmpty?: string;
      showAll?: string;
      showAllTracks?: string;
      showAllSupporters?: string;
      showAllCities?: string;
      citiesTitle?: string;
      citiesEmpty?: string;
      citiesModalCityColumn?: string;
      citiesModalCountryColumn?: string;
      citiesModalPlaysColumn?: string;
      tracksModalTrackColumn?: string;
      tracksModalPlaysColumn?: string;
      modalClose?: string;
      supportersTitle?: string;
      supportersEmpty?: string;
      supporterStatusPremium?: string;
      supporterDetail?: string;
      supporterBadgeActive?: string;
      supportersSectionHint?: string;
      supportersSectionHintAria?: string;
      revenueTitle?: string;
      revenueAlbumSales?: string;
      revenueSubscriberSupport?: string;
      blockNoData?: string;
      emptyTitle?: string;
      emptyDescription?: string;
      error?: string;
      retry?: string;
    };
    deleteAccount?: string;
    deleteAccountConfirmTitle?: string;
    deleteAccountWarningDescription?: string;
    deleteAccountWarningIntro?: string;
    deleteAccountPasswordPlaceholder?: string;
    deleteAccountPasswordHelper?: string;
    deleteAccountFinalWarning?: string;
    deleteAccountWarningProfile?: string;
    deleteAccountWarningAlbums?: string;
    deleteAccountWarningTracks?: string;
    deleteAccountWarningArticles?: string;
    deleteAccountWarningPurchases?: string;
    deleteAccountWarningArchive?: string;
    deleteAccountWarningPremium?: string;
    deleteAccountPasswordLabel?: string;
    deleteAccountDeleting?: string;
    deleteAccountFailed?: string;
    deleteAccountSuccessToast?: string;
    deleteAccountSuccessToastDescription?: string;
    albumPublishedSuccessToast?: string;
    albumPublishedSuccessToastDescription?: string;
    albumCreatedSuccessToast?: string;
    albumCreatedSuccessToastDescription?: string;
    albumStatusDraft?: string;
    articleStatusDraftChanges?: string;
    albumStatusReadyToPublish?: string;
    albumStatusPublished?: string;
    albumStatusHidden?: string;
    albumStatusHiddenHint?: string;
    /** Альбом временно скрыт администрацией (авторское право). */
    albumStatusTemporarilyHidden?: string;
    albumPublishHintNeedsTracks?: string;
    albumPublishHintNeedsCover?: string;
    albumPublishHintNeedsFields?: string;
    albumPublishHintTracksProcessing?: string;
    albumPublishHintTracksFailed?: string;
    albumPublishHintReady?: string;
    rightsAcknowledgment?: {
      label: string;
      userAgreementLink: string;
      requiredError: string;
    };
    publishAlbumFailed?: string;
    logout: string;
    dangerZone?: string;
    deleteAccountShort?: string;
    albumAccessAriaLabel?: string;
    albumCopyrightRestrictedHint?: string;
    profileFields: {
      name: string;
      namePlaceholder?: string;
      username: string;
      email: string;
      location: string;
      emailVerification?: {
        verified: string;
        notVerified: string;
        notVerifiedHint: string;
      };
    };
    uploadNewAlbum: string;
    uploadNewArticle: string;
    editAlbum: string;
    writeAndPublishArticles: string;
    newPost: string;
    dropTracksHere: string;
    chooseFiles: string;
    albumNoTracksOwnerTitle?: string;
    albumNoTracksOwnerDescription?: string;
    albumNoTracksOwnerDescriptionNeutral?: string;
    albumNoTracksOwnerAction?: string;
    albumNoTracksVisitorTitle?: string;
    albumNoTracksVisitorDescription?: string;
    /** Прогресс загрузки треков в альбом (перед процентом). */
    uploadingTracks: string;
    /** Кнопка отмены массовой загрузки треков. */
    cancelTrackUpload?: string;
    /** Подсказка о поддерживаемых форматах и лимите размера файла. */
    trackUploadFormatsHint?: string;
    additionalContent?: {
      sectionTitle?: string;
      emptyTitle?: string;
      emptyDescription?: string;
      emptyAction?: string;
      defaultTitle?: string;
      editTitleAria?: string;
      replaceAria?: string;
      deleteAria?: string;
      uploading?: string;
      confirmDelete?: string;
    };
    /** Заголовок при частичной загрузке: «Загружено {uploaded} из {total}». */
    uploadedTracksPartialTitle?: string;
    /** Вступление к списку файлов, которые не удалось загрузить. */
    uploadedTracksPartialFailuresIntro?: string;
    /** Сообщение при отмене загрузки пользователем. */
    uploadCancelled?: string;
    /** Вступление при полном провале загрузки всех файлов. */
    trackUploadAllFailedIntro?: string;
    trackUploadFileTooLarge?: string;
    trackUploadFileFailed?: string;
    trackUploadTimeout?: string;
    trackUploadNotAuthenticated?: string;
    trackUploadFailedGetUrl?: string;
    trackUploadInvalidServerResponse?: string;
    trackUploadFailedSave?: string;
    trackUploadUnknownError?: string;
    trackUploadAlbumNotFound?: string;
    lyrics: string;
    track: string;
    duration: string;
    status: string;
    actions: string;
    lyricsSynchronized: string;
    lyricsNotSynchronized: string;
    noLyrics: string;
    edit: string;
    sync: string;
    /** Заголовок модалки синхронизации текста с аудио */
    syncLyricsTitle?: string;
    removeSyncLyrics?: string;
    removeSyncLyricsConfirm?: string;
    downloadLyricsTimings?: string;
    uploadLyricsTimings?: string;
    lyricsTimingsLoadedToast?: string;
    syncLyricsMoreMenu?: string;
    /** Per-line trash control in sync editor — clears start/end times only */
    clearLineTimings?: string;
    lyricsSyncSavedToast?: string;
    lyricsSyncSavedToastDescription?: string;
    lyricsSyncRemovedToast?: string;
    add: string;
    prev: string;
    addLyrics: string;
    editLyrics: string;
    insertLyricsHere: string;
    cancel: string;
    save: string;
    preview: string;
    previewLyrics: string;
    close: string;
    instrumental: string;
    authorship: string;
    authorshipPlaceholder: string;
    editArticles: string;
    newAlbum: string;
    chooseFile: string;
    articleCover: string;
    replace: string;
    uploaded: string;
    editArticle: string;
    deleteArticle: string;
    errorLoadingArticles: string;
    errorLoadingConcerts?: string;
    concertsEmptyTitle?: string;
    concertsEmptyDescription?: string;
    createConcert?: string;
    editConcert?: string;
    deleteConcert?: string;
    concertHiddenFromPublicBadge?: string;
    confirmDeleteConcert?: string;
    errorDeletingConcert?: string;
    editConcertModal?: {
      titleCreate: string;
      titleEdit: string;
      city: string;
      venue: string;
      startsAt: string;
      doorsAt: string;
      ticketsUrl: string;
      save: string;
      cancel: string;
      close: string;
      saving: string;
      fieldRequired: string;
      ticketsUrlInvalid?: string;
    };
    pleaseSelectImageFile: string;
    failedToUploadCover: string;
    confirmAction: string;
    /** Пояснение в модалке подтверждения удаления и др. необратимых действий */
    confirmActionIrreversible?: string;
    /** Текст кнопки подтверждения для info / warning в модалке подтверждения */
    confirmationModalConfirm?: string;
    /** Текст кнопки подтверждения для необратимого (danger) действия — обычно «Удалить» */
    confirmationModalConfirmDelete?: string;
    /** Закрытие модалки с несохранённым вводом (общий паттерн кабинета) */
    closeDiscardConfirm?: {
      message?: string;
      stay?: string;
      discard?: string;
    };
    error: string;
    success?: string;
    /** Префикс сообщения «загружено N трек(ов)»; слово «трек» подставляется в коде с учётом числа. */
    uploadedTracksSuccessPrefix?: string;
    errorDeletingArticle: string;
    russian: string;
    english: string;
    dragToReorder?: string;
    clickToEdit?: string;
    editTrack?: string;
    trackTitle?: string;
    deleteTrack?: string;
    replaceTrackAudio?: string;
    replaceTrackAudioConfirmTitle?: string;
    replaceTrackAudioConfirmMessage?: string;
    replaceTrackAudioConfirm?: string;
    /** aria-label кнопки меню «доступ к треку» в списке треков альбома */
    trackAccessAriaLabel?: string;
    trackProcessing?: {
      pending: string;
      processing: string;
      enqueueFailed: string;
      pipelineFailed: string;
      enqueueFailedHint?: string;
      pipelineFailedHint?: string;
      workerUnavailableHint: string;
      retry: string;
      retryProcessing: string;
      retrying: string;
    };
    trackProcessingFailedAfterUpload?: string;
    trackProcessingRetryAllFailed?: string;
    /** Тексты пунктов меню видимости трека */
    trackVisibility?: DashboardTrackVisibilityLabels;
    /** aria-label кнопки доступа к статье (список в кабинете) */
    articleAccessAriaLabel?: string;
    /** Оверлей обложки статьи в режиме «только подписчики» */
    articleSubscribersOnlyOverlayTitle?: string;
    articleSubscribersOnlyOverlayHint?: string;
    /** Подписи меню видимости статьи (если нет — используются trackVisibility). */
    articleVisibility?: DashboardTrackVisibilityLabels;
    deleteAlbum?: string;
    albumDeletedSuccessToast?: string;
    albumDeletedSuccessToastWithTitle?: string;
    trackDeletedSuccessToast?: string;
    trackDeletedSuccessToastWithTitle?: string;
    articleDeletedSuccessToast?: string;
    articleDeletedSuccessToastWithTitle?: string;
    errorLoading?: string;
    failedToLoadAlbums?: string;
    selectLanguage?: string;
    changeAvatar?: string;
    /** Кнопка у аватара: «Edit» */
    avatarEdit?: string;
    /** Меню аватара: загрузка */
    uploadAvatarPhoto?: string;
    uploadAvatarImage?: string;
    changeAvatarImage?: string;
    /** Меню аватара: удаление */
    removeAvatarPhoto?: string;
    avatarFormatsHint?: string;
    /** Файл аватара больше лимита (2 MB) */
    avatarFileTooLarge?: string;
    headerImagesCount?: string;
    profileHero?: {
      pagePrivate?: string;
      pagePublic?: string;
      privateDescription?: string;
      publicDescription?: string;
      openArtistPage?: string;
    };
    publicProfilePreview?: {
      sectionTitle?: string;
      bandName?: string;
      bandNameEmpty?: string;
      primaryGenre?: string;
      genreEmpty?: string;
      publicUrl?: string;
      slugEmpty?: string;
      about?: string;
      aboutEmpty?: string;
      editDescription?: string;
      showMore?: string;
      showLess?: string;
      copy?: string;
      copied?: string;
      openPageHint?: string;
    };
    accountSectionTitle?: string;
    editProfile?: string;
    /** Listener → artist upgrade (profile / settings). */
    becomeArtistLead?: string;
    becomeArtist?: string;
    upgradeToArtist?: {
      title?: string;
      artistBandNameLabel?: string;
      artistBandNamePlaceholder?: string;
      artistBandNameRequired?: string;
      cancel?: string;
      continue?: string;
      continuing?: string;
      close?: string;
      upgradeFailed?: string;
    };
    errorSavingText?: string;
    enterLink: string;
    addImage: string;
    addDivider: string;
    makeLink: string;
    heading1: string;
    heading2: string;
    heading3: string;
    heading4: string;
    paragraph: string;
    bold: string;
    italic: string;
    listItem: string;
    quote: string;
    startTyping: string;
    removeImage: string;
    articleId: string;
    articleTitle: string;
    enterArticleTitle: string;
    description: string;
    publicationDate: string;
    genre: string;
    bandMembers: string;
    sessionMusicians: string;
    producing: string;
    masteredBy: string;
    recordedAt: string;
    mixedAt: string;
    confirmDeleteArticle: string;
    confirmDeleteAlbum: string;
    confirmDeleteTrack: string;
    errorNotAuthorized: string;
    errorArticleIdNotFound: string;
    uploadAndPublishAlbums: string;
    albumsEmptyTitle: string;
    albumsEmptyDescription: string;
    createYourFirstAlbum: string;
    articlesEmptyTitle: string;
    articlesEmptyDescription: string;
    createArticle: string;
    uploading: string;
    dragImageHereOr: string;
    loading?: string;
    saving?: string;
    mixer?: {
      title: string;
      emptyTitle: string;
      emptyDescription: string;
      createAlbum: string;
      noAlbums?: string;
      noTracksTitle?: string;
      noTracksDescription?: string;
      noTracksAction?: string;
    };
    collection?: {
      title: string;
      subtitle: string;
      slotsUsed: string;
      inArchiveSince: string;
      remove: string;
      removing: string;
      slotAvailable: string;
      slotsAvailablePlural: string;
      emptySlotHint: string;
      addArtistSlot?: string;
      addArtistSlotAria?: string;
      discoverArtists: string;
      emptyTitle: string;
      emptyDescription: string;
      archiveFull: string;
      archiveFullHint: string;
      archiveFullSlotsUsedSingular: string;
      archiveFullSlotsUsedPlural: string;
      archiveFullUpgradeAction: string;
      archiveFullUpgradeHint: string;
      upgradePlanButton: string;
      changePlanButton: string;
      planSectionLabel: string;
      subscriptionSectionLabel: string;
      subscriptionExpiredStatus: string;
      supportInactiveTitle: string;
      supportInactiveDescription: string;
      renewSupportButton: string;
      lockedUntil: string;
      lockedHint: string;
      canRemoveLabel: string;
      canRemoveHint: string;
      inactiveSlotHint: string;
      removeLockedPeriodHint: string;
      artistLockCardTooltip: string;
      removeSubscriptionTooltip: string;
      loading: string;
      loadError: string;
      removeError: string;
      removeExchangeHoldError?: string;
      removeExchangeHoldHint?: string;
      artistLockedError: string;
      removeRequiresSubscriptionError: string;
      collectionOverageHint: string;
      collectionInactiveAfterPlanChangeHint?: string;
      activeSlotsLabel: string;
      managePlanLink: string;
      subscriptionActiveLabel?: string;
      subscriptionExpiringLabel?: string;
      subscriptionExpiredLabel?: string;
      subscriptionRenewalDate?: string;
      subscriptionExpiredDescription?: string;
      renewSupportLink?: string;
      supportActiveLabel: string;
      planChangeBanner: string;
      selectMode: string;
      cancelSelect: string;
      selectedCount: string;
      removeSelected: string;
      activateSelected: string;
      activateArtist: string;
      inactiveCardTransferDisabledTooltip: string;
      activateRequiresSubscriptionTooltip: string;
      selectActivateHint: string;
      inactiveArtistsCount: string;
      activeArtistsSectionTitle?: string;
      inactiveArtistsSectionTitle?: string;
      clearCollection: string;
      cardMenuGift?: string;
      cardMenuActivate?: string;
      cardGiftBadge?: string;
      cardGiftBadgeInfoTooltip?: string;
      giftTitle?: string;
      giftOfferedCaption?: string;
      giftRecipientTitle?: string;
      giftRecipientSubtitle?: string;
      giftSearchSubtitle?: string;
      giftSearchPlaceholder?: string;
      giftSearchAria?: string;
      giftSearchClearAria?: string;
      giftSearchIdleTitle?: string;
      giftSearchIdleDescription?: string;
      giftSearchNoResultsTitle?: string;
      giftSearchNoResultsDescription?: string;
      giftBack?: string;
      giftSend?: string;
      giftSuccessTitle?: string;
      giftSuccessBody?: string;
      giftBackToCollection?: string;
      billingBackToSubscription?: string;
      giftRecipientListAria?: string;
      giftSearchErrorTitle?: string;
      giftSearchErrorDescription?: string;
      giftSearchLoadMore?: string;
      giftSendError?: string;
      giftSendErrorRecipientSubscription?: string;
      giftSendErrorArtistOwner?: string;
      giftSending?: string;
      giftRecipientHasCardLabel?: string;
      giftRecipientHasCardTooltip?: string;
      cardMenuExchange?: string;
      exchangesTitle?: string;
      exchangesRequireActiveArtistTooltip?: string;
      exchangeTitle?: string;
      exchangeNext?: string;
      exchangeSend?: string;
      exchangeOfferedCaption?: string;
      exchangeRecipientTitle?: string;
      exchangeRecipientSubtitle?: string;
      exchangeSearchIdleDescription?: string;
      exchangePremium?: string;
      exchangePickCardTitle?: string;
      exchangePickCardSubtitle?: string;
      exchangeYouGive?: string;
      exchangeYouReceive?: string;
      exchangeRecipientLabel?: string;
      exchangeCardsEmptyTitle?: string;
      exchangeCardsEmptyDescription?: string;
      exchangeCardsErrorTitle?: string;
      exchangeCardsErrorDescription?: string;
      exchangeConfirmTitle?: string;
      exchangeConfirmSubtitle?: string;
      exchangeValidForDays?: string;
      exchangeValidUntil?: string;
      exchangeIrreversible?: string;
      exchangeSendError?: string;
      exchangeSendErrorSubscription?: string;
      exchangeSendErrorAlreadyOffered?: string;
      exchangeSendErrorAlreadyHasCard?: string;
      exchangeSendErrorGift?: string;
      exchangeSendErrorRequestedCardMissing?: string;
      exchangeSendErrorOfferedCardMissing?: string;
      exchangeSendErrorBusy?: string;
      exchangeSendErrorUnavailable?: string;
      exchangeSuccessTitle?: string;
      exchangeSuccessBody?: string;
      exchangesIncoming?: string;
      exchangesOutgoing?: string;
      exchangesOfferTitle?: string;
      exchangesFromUser?: string;
      exchangesToUser?: string;
      exchangesAccept?: string;
      exchangesDecline?: string;
      exchangesView?: string;
      exchangesCompleted?: string;
      exchangesDeclined?: string;
      exchangesExpired?: string;
      exchangesPending?: string;
      exchangesEmptyIncomingTitle?: string;
      exchangesEmptyIncomingDescription?: string;
      exchangesEmptyOutgoingTitle?: string;
      exchangesEmptyOutgoingDescription?: string;
      exchangesLoadErrorTitle?: string;
      exchangesLoadErrorDescription?: string;
      exchangesActionError?: string;
      exchangesExpiredError?: string;
      cardMenuRemove?: string;
      cardMoreActions?: string;
      removeConfirmTitle?: string;
      removeConfirmMessage?: string;
      artistRemovedToast: string;
      artistsRemovedToast: string;
      collectionClearedToast: string;
      activateLimitError: string;
      activateError: string;
      billingCurrentPlanSection?: string;
      billingLastPlanSection?: string;
      billingSupportSection?: string;
      billingSupportActiveUntil?: string;
      billingSupportRemainingRelative?: string;
      billingSupportRemainingAbsolute?: string;
      billingNextChargeOn?: string;
      billingSupportExpiredOn?: string;
      billingChangePlanButton?: string;
      billingRecommendedPlanSection?: string;
      billingUpgradePlanButton?: string;
      billingCollectionUsageSection?: string;
      billingCollectionUsageCount?: string;
      billingCancelledBannerTitle?: string;
      billingCancelledBannerBody?: string;
      billingCancelledBannerCta?: string;
      billingExpiredBannerTitle?: string;
      billingExpiredBannerBody?: string;
      collectionExpiredBannerBody?: string;
      billingExpiredBannerCta?: string;
      billingPaymentFailedBannerTitle?: string;
      billingPaymentFailedBannerBody?: string;
      billingPaymentFailedBannerCta?: string;
      billingPaymentFailedNextRetry?: string;
      billingPaymentFailedGraceEnds?: string;
      billingDowngradeSlotsBannerTitle?: string;
      billingDowngradeSlotsBannerBody?: string;
      billingDowngradeSlotsBannerCta?: string;
      billingDisableAutoRenewLink?: string;
      billingDisableAutoRenewTitle?: string;
      billingDisableAutoRenewIntro?: string;
      billingDisableAutoRenewAccessTitle?: string;
      billingDisableAutoRenewAccessBodyRelative?: string;
      billingDisableAutoRenewAccessBodyAbsolute?: string;
      billingDisableAutoRenewAfterNoteLine1?: string;
      billingDisableAutoRenewAfterNoteLine2?: string;
      billingDisableAutoRenewConfirm?: string;
      billingPaymentMethodSection?: string;
      billingPaymentMethodChangeLink?: string;
      billingUnlinkPaymentLink?: string;
      billingUnlinkPaymentTitle?: string;
      billingUnlinkPaymentIntro?: string;
      billingUnlinkPaymentCardTitle?: string;
      billingUnlinkPaymentAccessTitle?: string;
      billingUnlinkPaymentAccessBodyAbsolute?: string;
      billingUnlinkPaymentAutoRenewNote?: string;
      billingUnlinkPaymentConfirm?: string;
      billingUnlinkPaymentError?: string;
      billingEnableAutoRenewTitle?: string;
      billingEnableAutoRenewIntro?: string;
      billingEnableAutoRenewNextChargeTitle?: string;
      billingEnableAutoRenewNextChargePriceLine?: string;
      billingEnableAutoRenewNextChargeDateLine?: string;
      billingEnableAutoRenewPaymentTitle?: string;
      billingEnableAutoRenewChangePayment?: string;
      billingEnableAutoRenewCancelNote?: string;
      billingEnableAutoRenewConfirm?: string;
      billingRebindPaymentTitle?: string;
      billingRebindPaymentIntro?: string;
      billingRebindPaymentEmptyTitle?: string;
      billingRebindPaymentEmptyBody?: string;
      billingRebindPaymentSecureTitle?: string;
      billingRebindPaymentSecureBody?: string;
      billingRebindPaymentConfirm?: string;
      billingRebindPaymentRedirectNote?: string;
      billingModalImmediateEffect?: string;
      billingAutoRenewPatchError?: string;
      billingAutoRenewDevResumeBlocked?: string;
      billingUpgradePlanTitle?: string;
      billingUpgradePlanIntro?: string;
      billingUpgradePlanChargeTitle?: string;
      billingUpgradePlanChargeLine?: string;
      billingUpgradePlanPeriodTitle?: string;
      billingUpgradePlanPeriodBody?: string;
      billingUpgradePlanSlotsTitle?: string;
      billingUpgradePlanSlotsBody?: string;
      billingUpgradePlanFromLabel?: string;
      billingUpgradePlanToLabel?: string;
      billingUpgradePlanNote?: string;
      billingUpgradePlanConfirm?: string;
      billingUpgradePlanRedirectNote?: string;
      billingDowngradePlanTitle?: string;
      billingDowngradePlanIntro?: string;
      billingDowngradePlanEffectiveTitle?: string;
      billingDowngradePlanEffectiveBody?: string;
      billingDowngradePlanKeepTitle?: string;
      billingDowngradePlanKeepBody?: string;
      billingDowngradePlanSlotsTitle?: string;
      billingDowngradePlanSlotsBody?: string;
      billingDowngradePlanNote?: string;
      billingDowngradePlanConfirm?: string;
      billingDowngradePlanFooterNote?: string;
      billingDowngradeBlockedError?: string;
      billingPlanChangeError?: string;
      billingCheckoutErrorGeneric?: string;
      billingCheckoutUpgradeIntentRequired?: string;
      billingCheckoutInProgress?: string;
      billingCheckoutNoSubscription?: string;
      billingCheckoutEmailNotVerified?: string;
      billingCheckoutNotAnUpgrade?: string;
      billingCheckoutInvalidStatus?: string;
      billingCheckoutInvalidPlan?: string;
      billingCheckoutProviderUnavailable?: string;
      billingCheckoutPaymentMethodRequired?: string;
      billingCheckoutCreateFailed?: string;
      billingCheckoutAutopaymentsNotEnabled?: string;
      billingCheckoutReceiptRejected?: string;
    };
    forms?: {};
    myPurchases?: {
      title: string;
      emptyTitle: string;
      emptyDescription: string;
      loadFailed: string;
      loadingPurchases: string;
      purchased: string;
      downloads: string;
      downloadAlbum: string;
      downloading: string;
      downloaded: string;
      download: string;
      tracks: string;
      tracksCountOne: string;
      tracksCountFew: string;
      tracksCountMany: string;
      downloadTrack: string;
      downloadFullAlbum: string;
      downloadAll: string;
      preparingDownload: string;
      removePurchase: string;
      removePurchaseConfirmTitle: string;
      removePurchaseConfirm: string;
      removePurchaseHint: string;
      removePurchaseFailed: string;
      removePurchaseSuccessToast: string;
      errorDownloadingTrack: string;
      errorDownloadingAlbum: string;
    };
    settingsModal?: {
      tabs: {
        general: string;
        profile: string;
        security: string;
      };
      fields: {
        bandName: string;
        primaryGenre: string;
        email: string;
        language: string;
        aboutBand: string;
        headerImages: string;
        password?: string;
        currentPassword: string;
        newPassword: string;
        confirmPassword: string;
        zoom?: string;
      };
      placeholders: {
        bandName: string;
        aboutBand: string;
      };
      hints: {
        languageDescription?: string;
        languageReloadNote?: string;
        primaryGenreCatalog: string;
        publicSlug: string;
        aboutBand: string;
        headerImages: string;
        coverImage: string;
      };
      headerImagesCards?: {
        sectionDescription: string;
        desktopTitle: string;
        addImage?: string;
        desktopCaption: string;
        desktopRecommended: string;
        desktopMinimum: string;
        mobileTitle: string;
        mobileCaption: string;
        mobileRecommended: string;
        mobileMinimum: string;
        replace: string;
        remove: string;
        supportedFormats: string;
      };
      buttons: {
        selectFiles: string;
        changePassword: string;
        uploadCover: string;
        replaceCover?: string;
        preview: string;
        setCover: string;
      };
      messages: {
        passwordUpdated: string;
        interfaceInDevelopment: string;
        coverEditTitle: string;
        coverEditInstruction: string;
        coverPreviewInstruction?: string;
        coverUploaded: string;
        coverUploadError: string;
        mobileAreaVisible: string;
        desktopAreaVisible: string;
      };
      validation: {
        enterCurrentPassword: string;
        enterNewPassword: string;
        passwordMinLength: string;
        passwordDifferent: string;
        passwordsNotMatch: string;
        fillAllFields: string;
        maxImages: string;
        invalidFileType: string;
        fileTooLarge: string;
        imageTooSmall: string;
        uploadError: string;
        networkError?: string;
      };
    };
    editAlbumModal?: {
      stepTitles: {
        step1: string;
        step2: string;
        step3: string;
        step4: string;
        step5: string;
      };
      fieldLabels: {
        artistGroupName: string;
        albumTitle: string;
        releaseDate: string;
        upcEan: string;
        albumArt: string;
        frontCover?: string;
        backCover?: string;
        coverRequired?: string;
        coverOptional?: string;
        description: string;
        allowDownloadSale: string;
        regularPrice: string;
        preorderReleaseDate: string;
      };
      placeholders: {
        upcEan: string;
        releaseDate: string;
        preorderDate: string;
        description: string;
        dragImageHere: string;
        chooseFile: string;
      };
      buttons: {
        replace: string;
        next: string;
        previous: string;
        saveChanges: string;
        createAlbum: string;
        publishAlbum: string;
        saving: string;
        add: string;
      };
      status: {
        uploading: string;
        uploaded: string;
        publishedCover: string;
        error: string;
      };
      helpText: {
        controlDownloadSale: string;
        fansCanBuyNow: string;
      };
      radioOptions: {
        no: string;
        yes: string;
        acceptPreorders: string;
      };
      step1Validation?: {
        requiredTitle?: string;
        requiredReleaseDate?: string;
        requiredUpcEan?: string;
        requiredDescription?: string;
        requiredCover?: string;
        requiredRegularPrice?: string;
        invalidRegularPrice?: string;
        requiredPreorderReleaseDate?: string;
      };
      step2?: {
        genre: string;
        tags: string;
        selectGenres: string;
        addTagPlaceholder: string;
        addTagButton: string;
        maxTagsReached: string;
        removeTag: string;
        /** Подпись под полем жанров при переходе на следующий шаг без выбора */
        requiredGenre?: string;
      };
      step3?: {
        recordedAt: string;
        mixedAt: string;
        masteredBy: string;
        addButton: string;
      };
      step4?: {
        albumCover: string;
        bandMembers: string;
        sessionMusicians: string;
        producer: string;
        addButton: string;
        photographer: string;
        photographerUrl: string;
        designer: string;
        designerUrl: string;
        acknowledgments: string;
        name: string;
        role: string;
        urlOptional: string;
      };
      /** Ошибки навигации шага «Кредиты» — текст под конкретным блоком формы */
      step4Validation?: {
        requiredDesigner?: string;
        requiredBandMembers?: string;
        requiredProducer?: string;
      };
      step5?: {
        purchase: string;
        streaming: string;
        selectService: string;
        url: string;
        save: string;
        cancel: string;
      };
      /** Подтверждение выхода из режима редактирования строки списка без сохранения */
      discardInlineEdit?: {
        message?: string;
        stay?: string;
        discard?: string;
      };
      /** Переход к редактированию другой строки при несохранённом черновике */
      switchEditConfirm?: {
        message?: string;
        stay?: string;
        discard?: string;
      };
      /** Блок продажи альбома (ЮKassa и т.п.) */
      albumSale?: {
        loadingPayment: string;
        sectionTitle: string;
        connectPaymentHint: string;
        connectPaymentButton: string;
        saleIntro: string;
        saleRadiogroupAriaLabel: string;
      };
    };
  };
  /**
   * Direct album checkout modal copy. Cart-step copy was removed when we
   * switched from cart-based UX to direct purchase (`AlbumCheckoutModal`).
   */
  checkout?: {
    checkout?: {
      emailAddress?: string;
      agreeToOffer?: string;
      publicOffer?: string;
      agreeToPrivacy?: string;
      privacyPolicy?: string;
    };
    payment?: {
      proceedToPayment?: string;
      processing?: string;
      securePaymentInfo?: string;
    };
    validation?: {
      emailRequired?: string;
      emailInvalid?: string;
      agreeToOfferRequired?: string;
      agreeToPrivacyRequired?: string;
    };
    /**
     * Auth-gate copy shown to guests before they're allowed into checkout.
     * Гость → Sign in / Create account → возврат в checkout после auth.
     */
    authGate?: {
      title?: string;
      description?: string;
      benefitLibrary?: string;
      benefitDevices?: string;
      benefitSecure?: string;
      signIn?: string;
      createAccount?: string;
      switchToSignIn?: string;
      switchToCreateAccount?: string;
    };
    /** One-shot toast after album checkout return (`returnTo`). */
    purchaseSuccessToast?: {
      title?: string;
      description?: string;
    };
    /** Album payment return pages (`/pay/status`, `/pay/success`, `/pay/fail`). */
    paymentSuccess?: {
      pageTitleSuccess?: string;
      pageTitleFail?: string;
      pageTitleResolve?: string;
      loading?: string;
      verifyErrorTitle?: string;
      missingReference?: string;
      fetchFailed?: string;
      reloadPage?: string;
      succeededTitle?: string;
      succeededSubtitle?: string;
      succeededMessage?: string;
      incompleteTitle?: string;
      incompleteMessage?: string;
      canceledTitle?: string;
      canceledMessage?: string;
      canceledWithReasonPrefix?: string;
      unknownTitle?: string;
      unknownStatusPrefix?: string;
      pollTimeoutTitle?: string;
      checkAgain?: string;
      amountLabel?: string;
      emailLabel?: string;
      orderNumberLabel?: string;
      downloadLinkSentPrefix?: string;
      redirectCountdownOne?: string;
      redirectCountdownMany?: string;
      successImageAlt?: string;
      myPurchases?: string;
      home?: string;
      returnNow?: string;
      tryAgain?: string;
      orderNotFoundTitle?: string;
      orderNotFoundMessage?: string;
      returnHome?: string;
    };
  };
}

export interface Tracks {
  id: number;
  title: string;
  artist: string;
  src: string;
  cover: string;
}
