import { useEffect, useState } from 'react';
import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { useEffectiveSearchParams } from '@shared/lib/hooks/useEffectiveLocation';
import { selectPublicArtistSlug } from '@shared/model/currentArtist';
import { fetchPublicArtistUserProfile } from '@shared/lib/publicArtistUserProfile';
import { hasPublicManagerContacts } from '@shared/lib/managerContactsFromSocialLinks';

export function usePublicArtistManagerContacts() {
  const { lang } = useLang();
  const [searchParams] = useEffectiveSearchParams();
  const publicArtistSlugFromStore = useAppSelector(selectPublicArtistSlug);
  const artistSlug = searchParams.get('artist')?.trim() || publicArtistSlugFromStore?.trim() || '';
  const isArtistPage = artistSlug.length > 0;

  const [managerTelegramUrl, setManagerTelegramUrl] = useState<string | null>(null);
  const [managerEmail, setManagerEmail] = useState<string | null>(null);
  const [managerContactsResolved, setManagerContactsResolved] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    const handleArtistUpdated = () => {
      setRefreshToken((token) => token + 1);
    };

    window.addEventListener('artist:updated', handleArtistUpdated);
    return () => window.removeEventListener('artist:updated', handleArtistUpdated);
  }, []);

  useEffect(() => {
    setManagerTelegramUrl(null);
    setManagerEmail(null);
    setManagerContactsResolved(false);
  }, [lang, isArtistPage, artistSlug]);

  useEffect(() => {
    if (!isArtistPage || !artistSlug) {
      setManagerTelegramUrl(null);
      setManagerEmail(null);
      setManagerContactsResolved(true);
      return;
    }

    let cancelled = false;
    setManagerContactsResolved(false);

    void fetchPublicArtistUserProfile(artistSlug, { lang })
      .then((profile) => {
        if (!cancelled) {
          setManagerTelegramUrl(profile?.managerTelegramUrl ?? null);
          setManagerEmail(profile?.managerEmail ?? null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setManagerContactsResolved(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [artistSlug, isArtistPage, lang, refreshToken]);

  const hasManagerContacts = hasPublicManagerContacts({
    managerEmail,
    managerTelegramUrl,
  });

  return {
    artistSlug,
    isArtistPage,
    managerTelegramUrl,
    managerEmail,
    managerContactsResolved,
    hasManagerContacts,
  };
}
