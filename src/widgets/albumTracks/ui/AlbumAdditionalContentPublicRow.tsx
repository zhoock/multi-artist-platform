import React, { useCallback, useState } from 'react';
import clsx from 'clsx';
import { Download as DownloadIcon, Lock as LockIcon } from 'lucide-react';
import type { AlbumAdditionalContentMeta } from '@shared/lib/albums/albumAdditionalContent';
import {
  formatAlbumAdditionalContentMetaLine,
  isAdditionalContentDownloadBlocked,
} from '@shared/lib/albums/albumAdditionalContent';
import type { SupportedLang } from '@shared/model/lang';
import { downloadPublicAlbumAdditionalContent } from '@shared/api/albumAdditionalContent';
import { useArchiveAccessModal } from '@shared/lib/archiveAccessModal';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { AlbumAdditionalContentIcon } from '@shared/ui/icons/AlbumAdditionalContentIcon';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import { TRACK_LIST_PLAY_ICON_SIZE } from '@shared/ui/icons/playerActionIcon';

const archiveDownloadIconProps = dashboardActionIconProps({ size: 18, strokeWidth: 1.75 });

type AlbumAdditionalContentPublicRowProps = {
  artistSlug: string;
  artistUserId?: string;
  albumId: string;
  content: AlbumAdditionalContentMeta;
  lang: SupportedLang;
  downloadAriaLabel?: string;
};

export function AlbumAdditionalContentPublicRow({
  artistSlug,
  artistUserId,
  albumId,
  content,
  lang,
  downloadAriaLabel = 'Download archive',
}: AlbumAdditionalContentPublicRowProps) {
  const [downloading, setDownloading] = useState(false);
  const locale = lang === 'ru' ? 'ru' : 'en';
  const metaLine = formatAlbumAdditionalContentMetaLine(content, locale);
  const downloadLocked = isAdditionalContentDownloadBlocked(content);
  const { requestAccess } = useArchiveAccessModal();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));

  const lockedAriaLabel =
    ui?.titles?.trackLockedAriaLabel ?? (lang === 'en' ? 'Unavailable' : 'Недоступно');
  const lockedAriaDescription =
    ui?.titles?.trackLockedAriaDescription ??
    (lang === 'en'
      ? 'Active artist support required to play'
      : 'Для воспроизведения нужна активная поддержка артиста');

  const handleDownload = useCallback(async () => {
    if (downloading || downloadLocked) return;
    setDownloading(true);
    try {
      await downloadPublicAlbumAdditionalContent({ artistSlug, albumId });
    } finally {
      setDownloading(false);
    }
  }, [albumId, artistSlug, downloadLocked, downloading]);

  const handleLockedClick = useCallback(() => {
    void requestAccess({
      artistUserId,
      artistSlug,
      onAccessGranted: () => {
        void handleDownload();
      },
    });
  }, [artistSlug, artistUserId, handleDownload, requestAccess]);

  const rowClassName = clsx(
    'tracks__btn tracks__btn--additional album-additional-content-public',
    downloadLocked && 'tracks__btn--locked'
  );

  const rowBody = (
    <>
      <span className="tracks__symbol album-additional-content-public__symbol" aria-hidden>
        <AlbumAdditionalContentIcon
          size={18}
          className={downloadLocked ? 'tracks__lock-icon' : undefined}
        />
      </span>
      <span className="tracks__title service-buttons__download-copy">
        <span className="tracks__title-text">{content.title}</span>
        <span className="service-buttons__download-subtitle">{metaLine}</span>
      </span>
      <span className="tracks__meta">
        {downloadLocked ? (
          <span className="tracks__duration-lock" aria-hidden>
            <LockIcon
              {...dashboardActionIconProps({
                size: TRACK_LIST_PLAY_ICON_SIZE,
                className: 'tracks__lock-icon',
              })}
            />
          </span>
        ) : (
          <button
            type="button"
            className="share-list__link"
            disabled={downloading}
            aria-label={downloadAriaLabel}
            onClick={() => void handleDownload()}
          >
            <DownloadIcon {...archiveDownloadIconProps} />
          </button>
        )}
      </span>
    </>
  );

  if (downloadLocked) {
    return (
      <button
        type="button"
        className={rowClassName}
        aria-label={[lockedAriaLabel, content.title, lockedAriaDescription]
          .filter(Boolean)
          .join(', ')}
        onClick={() => handleLockedClick()}
      >
        {rowBody}
      </button>
    );
  }

  return (
    <div className={rowClassName} role="listitem">
      {rowBody}
    </div>
  );
}
