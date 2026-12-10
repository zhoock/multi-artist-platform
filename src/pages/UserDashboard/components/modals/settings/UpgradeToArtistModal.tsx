import { useState, FormEvent, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Popup, PopupCloseButton } from '@shared/ui/popup';
import { isArtistAccount } from '@shared/lib/accountType';
import { upgradeToArtistAccount } from '@shared/lib/auth';
import { markFirstArtistOnboardingPending } from '@shared/lib/authIntent';
import {
  hasPendingArtistOnboarding,
  resolveArtistOnboardingDestination,
} from '@shared/lib/ownArtistPage';
import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { useFocusOnOpen } from '@shared/lib/hooks/useFocusOnOpen';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { DashboardButton } from '@shared/ui/dashboard';
import { ModalCloseIcon } from '@shared/ui/icons/ModalCloseIcon';
import './UpgradeToArtistModal.style.scss';

interface UpgradeToArtistModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUpgraded?: () => void;
}

export function UpgradeToArtistModal({ isOpen, onClose, onUpgraded }: UpgradeToArtistModalProps) {
  const { lang } = useLang();
  const navigate = useNavigate();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));

  const copy = useMemo(() => {
    const en = lang !== 'ru';
    const fallback = en
      ? {
          title: 'Become an artist',
          artistBandNameLabel: 'Artist / band name',
          artistBandNamePlaceholder: 'Enter your artist or band name',
          artistBandNameRequired: 'Artist / band name is required',
          cancel: 'Cancel',
          continue: 'Continue',
          continuing: 'Continuing…',
          close: 'Close',
          upgradeFailed: 'Could not upgrade account',
        }
      : {
          title: 'Стать артистом',
          artistBandNameLabel: 'Имя артиста / группы',
          artistBandNamePlaceholder: 'Укажите имя артиста или группы',
          artistBandNameRequired: 'Укажите имя артиста или группы',
          cancel: 'Отмена',
          continue: 'Продолжить',
          continuing: 'Сохранение…',
          close: 'Закрыть',
          upgradeFailed: 'Не удалось обновить аккаунт',
        };
    return { ...fallback, ...ui?.dashboard?.upgradeToArtist };
  }, [lang, ui?.dashboard?.upgradeToArtist]);

  const [artistName, setArtistName] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const requestCloseRef = useRef<(() => void) | null>(null);
  const nameInputRef = useFocusOnOpen<HTMLInputElement>(isOpen);

  const handleClose = () => {
    if (loading) return;
    setArtistName('');
    setFieldError(null);
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = artistName.trim();
    if (!trimmed) {
      setFieldError(copy.artistBandNameRequired);
      return;
    }

    setFieldError(null);
    setLoading(true);

    try {
      const result = await upgradeToArtistAccount(trimmed);
      if (result.success && result.data?.user) {
        const user = result.data.user;
        if (user.id && isArtistAccount(user)) {
          markFirstArtistOnboardingPending(user.id);
        }

        setArtistName('');
        onUpgraded?.();
        requestCloseRef.current?.();

        const destination = await resolveArtistOnboardingDestination(lang, {
          user,
          defaultDestination: '/',
          pendingRegistration: hasPendingArtistOnboarding(user),
        });
        navigate(destination, { replace: true });
        return;
      }
      setError(result.error || copy.upgradeFailed);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.upgradeFailed);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Popup
      isActive={isOpen}
      onClose={handleClose}
      closeBlocked={loading}
      requestCloseRef={requestCloseRef}
    >
      <div className="dashboard-compact-modal upgrade-to-artist-modal">
        <form className="dashboard-compact-modal__card" onSubmit={handleSubmit} noValidate>
          <header className="dashboard-compact-modal__header">
            <h2 className="dashboard-compact-modal__title">{copy.title}</h2>
            <PopupCloseButton
              className="dashboard-compact-modal__close"
              aria-label={copy.close}
              disabled={loading}
            >
              <ModalCloseIcon />
            </PopupCloseButton>
          </header>

          <div className="dashboard-compact-modal__body">
            {error ? (
              <p className="upgrade-to-artist-modal__error" role="alert">
                {error}
              </p>
            ) : null}

            <div className="upgrade-to-artist-modal__field">
              <label htmlFor="upgrade-artist-name" className="upgrade-to-artist-modal__label">
                {copy.artistBandNameLabel}
              </label>
              <input
                ref={nameInputRef}
                id="upgrade-artist-name"
                type="text"
                className={`dashboard-form-input upgrade-to-artist-modal__input${
                  fieldError ? ' upgrade-to-artist-modal__input--invalid' : ''
                }`}
                value={artistName}
                onChange={(e) => {
                  setArtistName(e.target.value);
                  if (fieldError) setFieldError(null);
                }}
                placeholder={copy.artistBandNamePlaceholder}
                autoComplete="organization"
                disabled={loading}
                aria-invalid={!!fieldError}
              />
              {fieldError ? (
                <p className="upgrade-to-artist-modal__field-error" role="alert">
                  {fieldError}
                </p>
              ) : null}
            </div>
          </div>

          <div className="dashboard-compact-modal__divider" aria-hidden="true" />

          <footer className="dashboard-modal-footer dashboard-compact-modal__footer">
            <DashboardButton as={PopupCloseButton} variant="outline" disabled={loading}>
              {copy.cancel}
            </DashboardButton>
            <DashboardButton type="submit" variant="primary" loading={loading} disabled={loading}>
              {loading ? copy.continuing : copy.continue}
            </DashboardButton>
          </footer>
        </form>
      </div>
    </Popup>
  );
}
