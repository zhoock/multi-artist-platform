import React, { useCallback, useState } from 'react';
import { Archive as ArchiveIcon, Download as DownloadIcon, Lock as LockIcon } from 'lucide-react';
import type { AlbumAdditionalContentMeta } from '@shared/lib/albums/albumAdditionalContent';
import {
  formatAlbumAdditionalContentMetaLine,
  isAdditionalContentDownloadBlocked,
} from '@shared/lib/albums/albumAdditionalContent';
import type { SupportedLang } from '@shared/model/lang';
import { downloadPublicAlbumAdditionalContent } from '@shared/api/albumAdditionalContent';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';

import { useArchiveAccessModal } from '@shared/lib/archiveAccessModal';

const archiveActionIconProps = dashboardActionIconProps({ size: 18, strokeWidth: 1.75 });
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';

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

  return (
    <div
      className="tracks__btn tracks__btn--additional album-additional-content-public"
      role="listitem"
    >
      <span className="tracks__symbol album-additional-content-public__symbol" aria-hidden>
        <ArchiveIcon {...dashboardActionIconProps({ size: 18 })} />
      </span>
      <span className="tracks__title service-buttons__download-copy">
        <span className="tracks__title-text">{content.title}</span>
        <span className="service-buttons__download-subtitle">{metaLine}</span>
      </span>
      <span className="tracks__meta">
        <button
          type="button"
          className="share-list__link"
          disabled={!downloadLocked && downloading}
          aria-label={downloadLocked ? lockedAriaLabel : downloadAriaLabel}
          title={downloadLocked ? lockedAriaDescription : undefined}
          onClick={() => (downloadLocked ? handleLockedClick() : void handleDownload())}
        >
          {downloadLocked ? (
            <LockIcon {...archiveActionIconProps} />
          ) : (
            <DownloadIcon {...archiveActionIconProps} />
          )}
        </button>
      </span>
    </div>
  );
}
