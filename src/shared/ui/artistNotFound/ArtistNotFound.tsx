import { useLayoutEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLang } from '@app/providers/lang';
import { buildLocalizedPublicPath } from '@shared/lib/i18n/routeLang/buildLocalizedPublicPath';
import { ServicePageLayout } from '@shared/ui/serviceScreen';

const COPY = {
  en: {
    title: 'Artist not found',
    subtitle: 'This page no longer exists',
    backToHome: 'Back to Home',
  },
  ru: {
    title: 'Артист не найден',
    subtitle: 'Эта страница больше не существует',
    backToHome: 'На главную',
  },
} as const;

export function ArtistNotFound() {
  const { lang } = useLang();
  const navigate = useNavigate();
  const copy = COPY[lang === 'ru' ? 'ru' : 'en'];

  useLayoutEffect(() => {
    document.body.classList.add('page--service-screen', 'page--artist-not-found');
    return () => {
      document.body.classList.remove('page--service-screen', 'page--artist-not-found');
    };
  }, []);

  return (
    <ServicePageLayout
      titleId="artist-not-found-title"
      pageTitle={copy.title}
      includePageTitle={false}
      title={copy.title}
      description={copy.subtitle}
      action={{
        label: copy.backToHome,
        onClick: () => navigate(buildLocalizedPublicPath(lang, '/'), { replace: true }),
      }}
    />
  );
}
