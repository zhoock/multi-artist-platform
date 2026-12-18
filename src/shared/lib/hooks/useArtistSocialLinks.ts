import { useCallback, useEffect, useState } from 'react';
import { loadSocialLinksFromDatabase } from '@entities/user/lib';
import { socialLinksToList, type SocialPlatform } from '@shared/constants/socialLinks';

export type ArtistSocialLinkItem = { platform: SocialPlatform; href: string };

export function useArtistSocialLinks(artistSlug: string | null) {
  const [socialItems, setSocialItems] = useState<ArtistSocialLinkItem[]>([]);
  const [resolved, setResolved] = useState(false);

  const loadLinks = useCallback(async () => {
    if (!artistSlug) {
      setSocialItems([]);
      setResolved(true);
      return;
    }

    setResolved(false);
    const links = await loadSocialLinksFromDatabase({ artistSlugOverride: artistSlug });
    setSocialItems(socialLinksToList(links));
    setResolved(true);
  }, [artistSlug]);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  useEffect(() => {
    const handleArtistUpdated = () => {
      void loadLinks();
    };
    window.addEventListener('artist:updated', handleArtistUpdated);
    return () => window.removeEventListener('artist:updated', handleArtistUpdated);
  }, [loadLinks]);

  return { socialItems, resolved };
}
