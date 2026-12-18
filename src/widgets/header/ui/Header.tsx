// src/widgets/header/ui/Header.tsx
import { memo, useEffect, useState, useRef, useCallback } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { Navigation } from '@features/navigation';
import { clearPremiumCheckoutAuthIntent } from '@shared/lib/authIntent';
import { appendReturnTo } from '@shared/lib/authReturnUrl';
import { shouldLeaveDeletedArtistPage } from '@shared/lib/accountDeletedSession';
import { useLang } from '@app/providers/lang'; // берём из контекста
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { isAuthenticated } from '@shared/lib/auth';
import type { SupportedLang } from '@shared/model/lang';
import { Hamburger } from '@shared/ui/hamburger';
import { House as HouseIcon } from 'lucide-react';
import { ProfileAvatarMenu } from './ProfileAvatarMenu';
import { HeaderNotificationsBell } from './HeaderNotificationsBell';
import { HeaderArtistContactManager } from './HeaderArtistContactManager';
import { buildLocalizedPublicPath, withLangPrefix } from '@shared/lib/i18n/routeLang';
import { attachHeaderDropdownOutsideDismiss } from '../lib/headerDropdownOutsideDismiss';
import './style.scss';

const LANG_OPTIONS: SupportedLang[] = ['en', 'ru'];

type Theme = 'light' | 'dark';

type HeaderProps = {
  theme: Theme;
  onToggleTheme: () => void;
  /** Открыто ли мобильное меню (оверлей Navigation) — для активного состояния гамбургера */
  navMenuOpen?: boolean;
  /** Открыть/закрыть мобильное меню — если передан, кнопка рендерится в конце шапки справа от авторизации */
  onNavMenuToggle?: () => void;
};

const HeaderComponent = ({
  theme,
  onToggleTheme,
  navMenuOpen = false,
  onNavMenuToggle,
}: HeaderProps) => {
  const { lang, setLang } = useLang(); // язык из контекста
  const location = useLocation();
  const navigate = useNavigate();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const localizedHomePath = buildLocalizedPublicPath(lang, '/');
  const homeLinkLabel = ui?.header?.goToHome ?? (lang === 'en' ? 'Home' : 'На главную');
  const isAuthed = isAuthenticated();
  const authParams = new URLSearchParams({ mode: 'login' });
  const leaveDeletedArtistPage = shouldLeaveDeletedArtistPage();
  if (!leaveDeletedArtistPage) {
    appendReturnTo(authParams, location);
  }
  const authBackgroundLocation = leaveDeletedArtistPage
    ? { pathname: localizedHomePath, search: '', hash: '', state: null, key: 'default' }
    : location;
  const [langOpen, setLangOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [contactManagerOpen, setContactManagerOpen] = useState(false);
  const langRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!langOpen) return;
    return attachHeaderDropdownOutsideDismiss(langRef.current, () => setLangOpen(false));
  }, [langOpen]);

  // Смена языка: URL (source of truth на public routes) + Redux; uiDictionary подгружается в Layout
  const changeLang = (newLang: SupportedLang) => {
    const currentPath = `${location.pathname}${location.search}${location.hash}`;
    const nextPath = withLangPrefix(newLang, currentPath);

    if (newLang !== lang) {
      setLang(newLang);
    }

    if (nextPath !== currentPath) {
      navigate(nextPath, { replace: true });
    }

    setLangOpen(false);
  };

  const openLang = useCallback(() => {
    setLangOpen((open) => !open);
  }, []);

  return (
    <header className="header">
      <div className="wrapper header__wrapper">
        <div className="header__start">
          <Link className="logo" to={localizedHomePath} aria-label={homeLinkLabel}>
            <HouseIcon className="logo__icon" size={22} strokeWidth={2} aria-hidden />
          </Link>

          <div className="lang-menu" ref={langRef}>
            <button
              className="lang-current"
              type="button"
              onClick={openLang}
              aria-haspopup="listbox"
              aria-expanded={langOpen}
              aria-label={`Выбрать язык. Текущий язык: ${lang === 'ru' ? 'Русский' : 'English'}`}
            >
              {lang.toUpperCase()}
            </button>
            <ul className={clsx('lang-list', { 'is-hidden': !langOpen })} role="listbox">
              {LANG_OPTIONS.map((l) => (
                <li key={l}>
                  <button
                    className={clsx('lang-option', { active: lang === l })}
                    onClick={() => changeLang(l)}
                    role="option"
                    aria-selected={lang === l}
                  >
                    {l.toUpperCase()}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Theme toggle temporarily hidden while light theme is disabled. */}
        </div>

        <div className="header__trailing">
          <Navigation />
          {isAuthed ? (
            <>
              <HeaderNotificationsBell
                closeWhenSiblingMenuOpen={langOpen || contactManagerOpen}
                onOpenChange={(open) => {
                  setNotifOpen(open);
                  if (open) {
                    setLangOpen(false);
                    setContactManagerOpen(false);
                  }
                }}
              />
              <HeaderArtistContactManager
                closeWhenSiblingMenuOpen={langOpen || notifOpen}
                onOpenChange={(open) => {
                  setContactManagerOpen(open);
                  if (open) {
                    setLangOpen(false);
                    setNotifOpen(false);
                  }
                }}
              />
              <ProfileAvatarMenu
                closeWhenLangMenuOpen={langOpen || notifOpen || contactManagerOpen}
                onOpenChange={(open) => {
                  if (open) {
                    setLangOpen(false);
                    setNotifOpen(false);
                    setContactManagerOpen(false);
                  }
                }}
              />
            </>
          ) : (
            <>
              <HeaderArtistContactManager
                closeWhenSiblingMenuOpen={langOpen}
                onOpenChange={(open) => {
                  setContactManagerOpen(open);
                  if (open) setLangOpen(false);
                }}
              />
              <Link
                className="header__sign-in"
                to={{ pathname: '/auth', search: `?${authParams.toString()}` }}
                state={{ backgroundLocation: authBackgroundLocation }}
                onClick={() => {
                  clearPremiumCheckoutAuthIntent();
                  setLangOpen(false);
                }}
              >
                {ui?.header?.signIn ?? 'Sign in'}
              </Link>
            </>
          )}
          {onNavMenuToggle ? (
            <Hamburger
              variant="inline"
              isActive={navMenuOpen}
              onToggle={onNavMenuToggle}
              behindDialogOverlap={navMenuOpen}
            />
          ) : null}
        </div>
      </div>
    </header>
  );
};

export const Header = memo(HeaderComponent);
