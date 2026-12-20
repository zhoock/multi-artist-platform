import React, { useEffect, useId, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  X as XIcon,
  Monitor as MonitorIcon,
  Smartphone as SmartphoneIcon,
  Replace as ReplaceIcon,
  Plus as PlusIcon,
  Info as InfoIcon,
} from 'lucide-react';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import { DashboardButton } from '@shared/ui/dashboard';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { useLang } from '@app/providers/lang';
import {
  CoverImageCropModal,
  DESKTOP_HEADER_CROP_PRESET,
  MOBILE_HEADER_CROP_PRESET,
  type CoverImageCropPreset,
} from '../modals/cover/CoverImageCropModal';
import {
  extractStoragePathFromProxyInput,
  normalizeProxyImageUrl,
} from '@shared/lib/proxyImageUrl';
import {
  uploadFile,
  deleteHeroImage,
  formatStorageUploadErrorForUi,
  StorageUploadError,
} from '@shared/api/storage';
import {
  assertHeroUploadBlobHasContent,
  HeroClientImageError,
} from '@shared/lib/heroClientImageIntegrity';
import { getUser } from '@shared/lib/auth';
import { uniqueUploadFileSuffix } from '@shared/lib/uniqueUploadFileSuffix';
import './HeaderImagesUpload.style.scss';

export type HeaderImageSlot = 'desktop' | 'mobile';

interface HeaderImagesUploadProps {
  desktopImage?: string | null;
  mobileImage?: string | null;
  onDesktopChange?: (storagePath: string | null) => void | Promise<boolean>;
  onMobileChange?: (storagePath: string | null) => void | Promise<boolean>;
  onUploadingChange?: (uploading: boolean) => void;
}

const MAX_FILE_SIZE = 15 * 1024 * 1024;
const ALLOWED_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
];

type SlotConfig = {
  slot: HeaderImageSlot;
  minWidth: number;
  minHeight: number;
  cropPreset: CoverImageCropPreset;
  fileNamePrefix: string;
  previewAspect: string;
};

const DESKTOP_SLOT: SlotConfig = {
  slot: 'desktop',
  minWidth: 1920,
  minHeight: 1140,
  cropPreset: DESKTOP_HEADER_CROP_PRESET,
  fileNamePrefix: 'hero',
  previewAspect: '16 / 9',
};

const MOBILE_SLOT: SlotConfig = {
  slot: 'mobile',
  minWidth: 800,
  minHeight: 1000,
  cropPreset: MOBILE_HEADER_CROP_PRESET,
  fileNamePrefix: 'hero-mobile',
  previewAspect: '4 / 5',
};

function extractPreviewUrl(imageSetOrUrl: string): string {
  if (imageSetOrUrl.includes('image-set')) {
    const urlMatch = imageSetOrUrl.match(/url\(['"]([^'"]+)['"]\)/);
    return urlMatch?.[1] ? normalizeProxyImageUrl(urlMatch[1]) : imageSetOrUrl;
  }
  return normalizeProxyImageUrl(imageSetOrUrl);
}

function validateImageFile(
  file: File,
  minWidth: number,
  minHeight: number
): Promise<{ valid: boolean; error?: string }> {
  return new Promise((resolve) => {
    if (!ALLOWED_TYPES.includes(file.type.toLowerCase())) {
      resolve({ valid: false, error: 'invalidFileType' });
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      resolve({ valid: false, error: 'fileTooLarge' });
      return;
    }

    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      if (img.width < minWidth || img.height < minHeight) {
        resolve({ valid: false, error: 'imageTooSmall' });
      } else {
        resolve({ valid: true });
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ valid: false, error: 'uploadError' });
    };
    img.src = objectUrl;
  });
}

export function HeaderImagesUpload({
  desktopImage = null,
  mobileImage = null,
  onDesktopChange,
  onMobileChange,
  onUploadingChange,
}: HeaderImagesUploadProps) {
  const { lang } = useLang();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const copy = ui?.dashboard?.settingsModal?.headerImagesCards;
  const validation = ui?.dashboard?.settingsModal?.validation;

  const [desktop, setDesktop] = useState<string | null>(desktopImage);
  const [mobile, setMobile] = useState<string | null>(mobileImage);
  const [activeSlot, setActiveSlot] = useState<HeaderImageSlot | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isCropModalOpen, setIsCropModalOpen] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const desktopInputRef = useRef<HTMLInputElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);
  const desktopInputId = useId();
  const mobileInputId = useId();

  useEffect(() => {
    onUploadingChange?.(isUploading);
  }, [isUploading, onUploadingChange]);

  useEffect(() => {
    setDesktop(desktopImage?.trim() || null);
  }, [desktopImage]);

  useEffect(() => {
    setMobile(mobileImage?.trim() || null);
  }, [mobileImage]);

  const slotConfig = (slot: HeaderImageSlot): SlotConfig =>
    slot === 'desktop' ? DESKTOP_SLOT : MOBILE_SLOT;

  const resolveValidationMessage = (
    code: string | undefined,
    minWidth: number,
    minHeight: number
  ): string => {
    switch (code) {
      case 'invalidFileType':
        return validation?.invalidFileType ?? 'Unsupported file format';
      case 'fileTooLarge':
        return (validation?.fileTooLarge ?? 'File is too large').replace('{size}', '15');
      case 'imageTooSmall':
        return (validation?.imageTooSmall ?? 'Image is too small')
          .replace('{width}', String(minWidth))
          .replace('{height}', String(minHeight));
      default:
        return validation?.uploadError ?? 'Upload error';
    }
  };

  const beginFileSelect = async (file: File, slot: HeaderImageSlot) => {
    setError(null);
    const config = slotConfig(slot);
    const result = await validateImageFile(file, config.minWidth, config.minHeight);
    if (!result.valid) {
      setError(resolveValidationMessage(result.error, config.minWidth, config.minHeight));
      return;
    }
    setActiveSlot(slot);
    setSelectedFile(file);
    setIsCropModalOpen(true);
  };

  const handleInputChange = (slot: HeaderImageSlot) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void beginFileSelect(file, slot);
    e.target.value = '';
  };

  const persistSlot = async (
    slot: HeaderImageSlot,
    storagePath: string | null
  ): Promise<boolean> => {
    if (slot === 'desktop') {
      const payload = storagePath ? [storagePath] : [];
      setDesktop(storagePath);
      if (!onDesktopChange) return true;
      const result = onDesktopChange(storagePath);
      if (result instanceof Promise) {
        return (await result) !== false;
      }
      return true;
    }
    setMobile(storagePath);
    if (!onMobileChange) return true;
    const result = onMobileChange(storagePath);
    if (result instanceof Promise) {
      return (await result) !== false;
    }
    return true;
  };

  const handleSaveCrop = async (croppedBlob: Blob) => {
    if (!activeSlot) return;

    const config = slotConfig(activeSlot);
    const previousPath = activeSlot === 'desktop' ? desktop : mobile;

    try {
      setIsUploading(true);
      setError(null);

      const user = getUser();
      if (!user?.id) {
        throw new Error('User not authenticated');
      }

      const fileName = `${config.fileNamePrefix}-${uniqueUploadFileSuffix()}.jpg`;
      await assertHeroUploadBlobHasContent(croppedBlob, activeSlot);

      const url = await uploadFile({
        userId: user.id,
        category: 'hero',
        file: croppedBlob,
        fileName,
        contentType: 'image/jpeg',
        upsert: false,
      });

      if (!url) {
        throw new StorageUploadError('Failed to upload image', { code: 'HERO_UPLOAD_NO_URL' });
      }

      const storagePath = extractStoragePathFromProxyInput(url) ?? url;
      const ok = await persistSlot(activeSlot, storagePath);
      if (!ok) {
        throw new Error('Failed to persist header images');
      }

      if (previousPath && previousPath !== storagePath) {
        void deleteHeroImage(previousPath);
      }

      setIsCropModalOpen(false);
      setSelectedFile(null);
      setActiveSlot(null);
    } catch (err) {
      console.error('[HeaderImagesUpload] upload failed', err);
      if (err instanceof HeroClientImageError || err instanceof StorageUploadError) {
        setError(formatStorageUploadErrorForUi(err));
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError(ui?.dashboard?.settingsModal?.messages?.coverUploadError ?? 'Upload failed');
      }
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemove = async (slot: HeaderImageSlot) => {
    const current = slot === 'desktop' ? desktop : mobile;
    if (!current) return;

    try {
      await deleteHeroImage(current);
    } catch (removeError) {
      console.warn('[HeaderImagesUpload] Storage delete failed', removeError);
    }

    const ok = await persistSlot(slot, null);
    if (!ok) {
      setError(validation?.uploadError ?? 'Failed to save');
    } else {
      setError(null);
    }
  };

  const openFilePicker = (slot: HeaderImageSlot) => {
    if (isUploading) return;
    if (slot === 'desktop') {
      desktopInputRef.current?.click();
    } else {
      mobileInputRef.current?.click();
    }
  };

  const slotCopy = (slot: HeaderImageSlot) => ({
    title: slot === 'desktop' ? (copy?.desktopTitle ?? 'Desktop') : (copy?.mobileTitle ?? 'Mobile'),
    caption:
      slot === 'desktop'
        ? (copy?.desktopCaption ?? 'Main header image for the artist page.')
        : (copy?.mobileCaption ?? 'Image for the mobile card.'),
    recommended:
      slot === 'desktop'
        ? (copy?.desktopRecommended ?? 'Recommended: 2560 × 1522')
        : (copy?.mobileRecommended ?? 'Recommended: 1600 × 2000'),
    minimum:
      slot === 'desktop'
        ? (copy?.desktopMinimum ?? 'Minimum: 1920 × 1140')
        : (copy?.mobileMinimum ?? 'Minimum: 800 × 1000'),
  });

  const replaceLabel =
    copy?.replace ?? ui?.dashboard?.editAlbumModal?.buttons?.replace ?? 'Replace';
  const addImageLabel = copy?.addImage ?? ui?.dashboard?.addImage ?? 'Add image';

  const renderSizeHints = (slot: HeaderImageSlot, className?: string) => {
    const { recommended, minimum } = slotCopy(slot);
    return (
      <div className={clsx('header-images-upload__size-hints', className)}>
        <span>{recommended}</span>
        <span>{minimum}</span>
      </div>
    );
  };

  const renderSlotHead = (slot: HeaderImageSlot) => {
    const LeadIcon = slot === 'desktop' ? MonitorIcon : SmartphoneIcon;
    const { title, caption } = slotCopy(slot);
    return (
      <div className="header-images-upload__slot-head">
        <LeadIcon
          className="header-images-upload__slot-icon"
          {...dashboardActionIconProps({ size: 18 })}
          aria-hidden
        />
        <div className="header-images-upload__slot-text">
          <div className="header-images-upload__slot-title">{title}</div>
          <p className="header-images-upload__slot-caption">{caption}</p>
        </div>
      </div>
    );
  };

  const renderPreview = (slot: HeaderImageSlot) => {
    const imagePath = slot === 'desktop' ? desktop : mobile;
    const previewUrl = imagePath ? extractPreviewUrl(imagePath) : null;

    return (
      <div
        className={clsx(
          'header-images-upload__preview',
          `header-images-upload__preview--${slot}`,
          !previewUrl && 'header-images-upload__preview--empty'
        )}
      >
        {previewUrl ? (
          <>
            <img
              src={previewUrl}
              alt=""
              className="header-images-upload__preview-image"
              role="presentation"
            />
            <button
              type="button"
              className="header-images-upload__remove"
              onClick={() => void handleRemove(slot)}
              aria-label={copy?.remove ?? 'Remove image'}
            >
              <XIcon {...dashboardActionIconProps({ size: 16 })} />
            </button>
          </>
        ) : (
          <button
            type="button"
            className="header-images-upload__preview-add"
            onClick={() => openFilePicker(slot)}
            disabled={isUploading}
          >
            <PlusIcon
              className="header-images-upload__preview-add-icon"
              {...dashboardActionIconProps({ size: 24 })}
              aria-hidden
            />
            <span>{addImageLabel}</span>
          </button>
        )}
      </div>
    );
  };

  const renderSlotActions = (slot: HeaderImageSlot) => {
    const imagePath = slot === 'desktop' ? desktop : mobile;
    if (!imagePath) return null;

    return (
      <div className="header-images-upload__slot-actions">
        <DashboardButton
          type="button"
          variant="outline"
          disabled={isUploading}
          onClick={() => openFilePicker(slot)}
        >
          <ReplaceIcon {...dashboardActionIconProps({ size: 16 })} aria-hidden />
          {replaceLabel}
        </DashboardButton>
        {renderSizeHints(slot)}
      </div>
    );
  };

  const desktopHasImage = Boolean(desktop);
  const mobileHasImage = Boolean(mobile);

  const formatsLine =
    copy?.supportedFormats ?? 'Supported formats: JPG, PNG, WEBP, AVIF, HEIC/HEIF.';

  return (
    <>
      <div className="header-images-upload">
        <div className="header-images-upload__grid">
          <div className="header-images-upload__grid-head header-images-upload__grid-head--desktop">
            {renderSlotHead('desktop')}
          </div>
          <div className="header-images-upload__grid-head header-images-upload__grid-head--mobile">
            {renderSlotHead('mobile')}
          </div>

          <div className="header-images-upload__grid-preview header-images-upload__grid-preview--desktop">
            {renderPreview('desktop')}
          </div>
          <div className="header-images-upload__grid-mobile-media">{renderPreview('mobile')}</div>

          {desktopHasImage ? (
            <div className="header-images-upload__grid-actions header-images-upload__grid-actions--desktop">
              {renderSlotActions('desktop')}
            </div>
          ) : (
            <div className="header-images-upload__grid-meta header-images-upload__grid-meta--desktop">
              {renderSizeHints('desktop')}
            </div>
          )}

          {mobileHasImage ? (
            <div className="header-images-upload__grid-actions header-images-upload__grid-actions--mobile">
              {renderSlotActions('mobile')}
            </div>
          ) : (
            <div className="header-images-upload__grid-meta header-images-upload__grid-meta--mobile">
              {renderSizeHints('mobile')}
            </div>
          )}

          <input
            id={desktopInputId}
            ref={desktopInputRef}
            type="file"
            accept={ALLOWED_TYPES.join(',')}
            className="header-images-upload__input"
            onChange={handleInputChange('desktop')}
          />
          <input
            id={mobileInputId}
            ref={mobileInputRef}
            type="file"
            accept={ALLOWED_TYPES.join(',')}
            className="header-images-upload__input"
            onChange={handleInputChange('mobile')}
          />
        </div>
        <p className="header-images-upload__formats">
          <InfoIcon
            className="header-images-upload__formats-icon"
            {...dashboardActionIconProps({ size: 14 })}
            aria-hidden
          />
          {formatsLine}
        </p>
        {error ? <div className="header-images-upload__error">{error}</div> : null}
      </div>

      <CoverImageCropModal
        isOpen={isCropModalOpen}
        imageFile={selectedFile}
        cropPreset={activeSlot ? slotConfig(activeSlot).cropPreset : DESKTOP_HEADER_CROP_PRESET}
        onClose={() => {
          setIsCropModalOpen(false);
          setSelectedFile(null);
          setActiveSlot(null);
        }}
        onSave={handleSaveCrop}
      />
    </>
  );
}
