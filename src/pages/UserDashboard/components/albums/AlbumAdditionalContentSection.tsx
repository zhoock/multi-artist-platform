import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  Archive as ArchiveIcon,
  FileArchive as FileArchiveIcon,
  Pencil as PencilIcon,
  Plus as PlusIcon,
  Replace as ReplaceIcon,
  Trash2 as Trash2Icon,
} from 'lucide-react';
import type { IInterface } from '@models';
import type { SupportedLang } from '@shared/model/lang';
import type { AlbumAdditionalContentMeta } from '@shared/lib/albums/albumAdditionalContent';
import {
  formatAlbumAdditionalContentMetaLine,
  isZipUploadFile,
} from '@shared/lib/albums/albumAdditionalContent';
import { normalizeTrackVisibility, type TrackVisibility } from '@shared/lib/tracks/trackVisibility';
import { EmptyState } from '@shared/ui/emptyState';
import { DashboardButton, DashboardCard } from '@shared/ui/dashboard';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import { ArticleAccessControl } from '../articles/ArticleAccessControl';

const ZIP_ACCEPT = '.zip,application/zip,application/x-zip-compressed';
const ARCHIVE_ICON_SIZE = 48;

type DashboardUi = NonNullable<IInterface['dashboard']> & {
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
};

export type AlbumAdditionalContentSectionProps = {
  albumId: string;
  content: AlbumAdditionalContentMeta | null | undefined;
  ui: IInterface | undefined;
  lang: SupportedLang;
  uploading: boolean;
  uploadProgress: number;
  accessMenuOpen: boolean;
  onAccessMenuOpenChange: (open: boolean) => void;
  onPickFile: (albumId: string, file: File) => void;
  onReplaceFile: (albumId: string, file: File) => void;
  onTitleChange: (albumId: string, title: string) => Promise<void>;
  onVisibilityChange: (albumId: string, visibility: TrackVisibility) => Promise<void>;
  onDeleteRequest: (albumId: string, title: string) => void;
};

export function AlbumAdditionalContentSection({
  albumId,
  content,
  ui,
  lang,
  uploading,
  uploadProgress,
  accessMenuOpen,
  onAccessMenuOpenChange,
  onPickFile,
  onReplaceFile,
  onTitleChange,
  onVisibilityChange,
  onDeleteRequest,
}: AlbumAdditionalContentSectionProps) {
  const d = (ui?.dashboard as DashboardUi | undefined)?.additionalContent;
  const sectionTitle =
    d?.sectionTitle ?? (lang === 'en' ? 'Additional content' : 'Дополнительный контент');
  const emptyTitle =
    d?.emptyTitle ?? (lang === 'en' ? 'No additional content' : 'Нет дополнительного контента');
  const emptyDescription =
    d?.emptyDescription ??
    (lang === 'en'
      ? 'Upload a ZIP archive with photos, booklet or other materials for this album.'
      : 'Загрузите ZIP-архив с фото, буклетом или другими материалами для этого альбома.');
  const emptyAction = d?.emptyAction ?? (lang === 'en' ? 'Add archive' : 'Добавить архив');

  const addInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const rowId = useId();
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editedTitle, setEditedTitle] = useState(content?.title ?? '');

  useEffect(() => {
    if (!isEditingTitle) {
      setEditedTitle(content?.title ?? '');
    }
  }, [content?.title, isEditingTitle]);

  const openAddPicker = useCallback(() => {
    addInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>, mode: 'add' | 'replace') => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      if (!isZipUploadFile(file)) return;
      if (mode === 'add') {
        onPickFile(albumId, file);
      } else {
        onReplaceFile(albumId, file);
      }
    },
    [albumId, onPickFile, onReplaceFile]
  );

  const handleTitleBlur = useCallback(async () => {
    const next = editedTitle.trim();
    const fallback = d?.defaultTitle ?? (lang === 'en' ? 'Photo Archive' : 'Фотоархив');
    const resolved = next || fallback;
    setIsEditingTitle(false);
    if (!content || resolved === content.title) return;
    await onTitleChange(albumId, resolved);
  }, [albumId, content, d?.defaultTitle, editedTitle, lang, onTitleChange]);

  const visibility: TrackVisibility = normalizeTrackVisibility(content?.visibility);

  return (
    <section className="user-dashboard__additional-content" aria-labelledby={`${rowId}-heading`}>
      <h4 id={`${rowId}-heading`} className="user-dashboard__additional-content-heading">
        {sectionTitle}
      </h4>

      {!content ? (
        <input
          ref={addInputRef}
          type="file"
          accept={ZIP_ACCEPT}
          style={{ display: 'none' }}
          onChange={(e) => handleFileChange(e, 'add')}
        />
      ) : (
        <input
          ref={replaceInputRef}
          type="file"
          accept={ZIP_ACCEPT}
          style={{ display: 'none' }}
          onChange={(e) => handleFileChange(e, 'replace')}
        />
      )}

      {!content ? (
        <div className="user-dashboard__track-upload user-dashboard__additional-content-empty">
          {uploading ? (
            <MotionUploadProgress
              label={d?.uploading ?? (lang === 'en' ? 'Uploading archive…' : 'Загрузка архива…')}
              percent={uploadProgress}
            />
          ) : (
            <EmptyState
              layout="inline"
              className="user-dashboard__album-no-tracks-empty"
              icon={
                <FileArchiveIcon
                  {...dashboardActionIconProps({
                    size: ARCHIVE_ICON_SIZE,
                    strokeWidth: 1.5,
                  })}
                />
              }
              title={emptyTitle}
              description={emptyDescription}
              primaryAction={{
                label: emptyAction,
                onClick: openAddPicker,
                icon: <PlusIcon {...dashboardActionIconProps({ size: 18 })} />,
              }}
              actionsVariant="dashboard"
            />
          )}
        </div>
      ) : (
        <DashboardCard
          as="article"
          className="user-dashboard__expanded-track-card"
          id={`dashboard-additional-content-row-${albumId}`}
        >
          <div
            className={clsx(
              'user-dashboard__expanded-track-header',
              'user-dashboard__additional-content-row',
              {
                'user-dashboard__expanded-track-header--access-menu-open': accessMenuOpen,
              }
            )}
          >
            <span className="user-dashboard__additional-content-icon" aria-hidden>
              <ArchiveIcon {...dashboardActionIconProps({ size: 20 })} />
            </span>

            <div className="user-dashboard__additional-content-text">
              {isEditingTitle ? (
                <input
                  ref={titleInputRef}
                  type="text"
                  className="dashboard-form-input user-dashboard__additional-content-title-input"
                  value={editedTitle}
                  maxLength={200}
                  aria-label={
                    d?.editTitleAria ?? (lang === 'en' ? 'Archive title' : 'Название архива')
                  }
                  onChange={(e) => setEditedTitle(e.target.value)}
                  onBlur={() => void handleTitleBlur()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleTitleBlur();
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setEditedTitle(content.title);
                      setIsEditingTitle(false);
                    }
                  }}
                  onClick={(e) => e.stopPropagation()}
                />
              ) : (
                <div className="user-dashboard__additional-content-title">{content.title}</div>
              )}
              <div className="user-dashboard__additional-content-meta">
                {formatAlbumAdditionalContentMetaLine(content, lang === 'ru' ? 'ru' : 'en')}
              </div>
            </div>

            <div
              className="user-dashboard__expanded-track-toolbar"
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              role="presentation"
            >
              <span className="user-dashboard__expanded-track-access-slot">
                <ArticleAccessControl
                  articleId={albumId}
                  visibility={visibility}
                  ui={ui}
                  lang={lang}
                  menuOpen={accessMenuOpen}
                  onMenuOpenChange={onAccessMenuOpenChange}
                  onPickVisibility={(v) => void onVisibilityChange(albumId, v)}
                  getRowElement={() =>
                    document.getElementById(`dashboard-additional-content-row-${albumId}`)
                  }
                />
              </span>

              <div className="user-dashboard__expanded-track-actions">
                <DashboardButton
                  variant="icon"
                  disabled={uploading}
                  onClick={() => replaceInputRef.current?.click()}
                  aria-label={
                    d?.replaceAria ?? (lang === 'en' ? 'Replace archive' : 'Заменить архив')
                  }
                  title={d?.replaceAria ?? (lang === 'en' ? 'Replace archive' : 'Заменить архив')}
                >
                  <ReplaceIcon {...dashboardActionIconProps()} />
                </DashboardButton>
                <DashboardButton
                  variant="icon"
                  disabled={uploading}
                  onClick={() => {
                    setEditedTitle(content.title);
                    setIsEditingTitle(true);
                    window.setTimeout(() => titleInputRef.current?.focus(), 0);
                  }}
                  aria-label={
                    d?.editTitleAria ?? (lang === 'en' ? 'Edit title' : 'Изменить название')
                  }
                >
                  <PencilIcon {...dashboardActionIconProps()} />
                </DashboardButton>
                <DashboardButton
                  variant="icon"
                  className="user-dashboard__expanded-track-action-delete"
                  disabled={uploading}
                  onClick={() => onDeleteRequest(albumId, content.title)}
                  aria-label={d?.deleteAria ?? (lang === 'en' ? 'Delete archive' : 'Удалить архив')}
                >
                  <Trash2Icon {...dashboardActionIconProps()} />
                </DashboardButton>
              </div>
            </div>
          </div>
          {uploading ? (
            <div className="user-dashboard__additional-content-upload-progress">
              <MotionUploadProgress
                label={d?.uploading ?? (lang === 'en' ? 'Uploading archive…' : 'Загрузка архива…')}
                percent={uploadProgress}
              />
            </div>
          ) : null}
        </DashboardCard>
      )}
    </section>
  );
}

function MotionUploadProgress({ label, percent }: { label: string; percent: number }) {
  return (
    <div className="user-dashboard__track-upload-progress">
      <div className="user-dashboard__track-upload-text">
        {label} {Math.round(percent)}%
      </div>
      <div className="user-dashboard__track-upload-progress-bar">
        <div
          className="user-dashboard__track-upload-progress-fill"
          style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
        />
      </div>
    </div>
  );
}
