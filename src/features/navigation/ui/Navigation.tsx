// src/components/Navigation/Navigation.tsx
import { memo } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { SlidersHorizontal as SlidersHorizontalIcon } from 'lucide-react';
import { NavigationProps } from '@models';
import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { selectPublicArtistSlug } from '@shared/model/currentArtist';
import { isHelpLoaderPath } from '@entities/help/lib/helpRouteMatch';
import { isStemsLoaderPath } from '@routes/loaders/albumsLoader';
import { buildLocalizedPublicPathWithArtist } from '@shared/lib/seo/publicPagePaths';
import { useEffectiveSearchParams } from '@shared/lib/hooks/useEffectiveLocation';
import './style.scss';

const NavigationComponent = ({ onToggle }: NavigationProps) => {
  const { lang } = useLang();
  const location = useLocation();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const [searchParams] = useEffectiveSearchParams();
  const publicArtistSlugFromStore = useAppSelector(selectPublicArtistSlug);
  const publicArtistSlug =
    searchParams.get('artist')?.trim() || publicArtistSlugFromStore?.trim() || null;
  const mixerNavActive = isStemsLoaderPath(location.pathname);

  // UI словарь загружается через loader

  const fallbackLabels = {
    stems: lang === 'en' ? 'mixer' : 'миксер',
  };

  const menu = ui?.menu ?? {};
  const labels = {
    stems: menu.stems ?? fallbackLabels.stems,
  };

  if (isHelpLoaderPath(location.pathname)) {
    return null;
  }

  return (
    <nav className="header__menu">
      <ul className="header__links-list">
        {[
          {
            to: buildLocalizedPublicPathWithArtist(lang, '/stems', publicArtistSlug),
            label: labels.stems,
          },
        ].map(({ to, label }) => (
          <li key="stems">
            <NavLink
              to={to}
              title={label ?? undefined}
              aria-label={label ?? undefined}
              onClick={onToggle}
              className={({ isPending }) =>
                clsx('header__link', { active: mixerNavActive, pending: isPending })
              }
            >
              <SlidersHorizontalIcon
                className="header__link-icon"
                size={22}
                strokeWidth={2}
                aria-hidden
              />
              {label ? <span className="header__link-label">{label}</span> : null}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
};

export const Navigation = memo(NavigationComponent);
