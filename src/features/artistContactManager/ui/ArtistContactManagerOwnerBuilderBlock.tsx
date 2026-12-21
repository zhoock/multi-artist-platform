import { Mail as MailIcon } from 'lucide-react';
import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import {
  ArtistPageBuilderBlock,
  artistPageBuilderSectionIconProps,
  useArtistPageBuilderNav,
} from '@shared/ui/artistPageBuilder';

import './ArtistContactManagerOwnerBuilderBlock.scss';

export function ArtistContactManagerOwnerBuilderBlock() {
  const { lang } = useLang();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const { openDashboard } = useArtistPageBuilderNav();

  return (
    <div className="artist-contact-manager-owner-builder">
      <ArtistPageBuilderBlock
        layout="section"
        icon={<MailIcon {...artistPageBuilderSectionIconProps()} />}
        title={
          ui?.artistPageBuilder?.managerContacts?.title ?? 'Add manager contacts for your audience'
        }
        description={
          ui?.artistPageBuilder?.managerContacts?.text ??
          'Add Telegram and email so listeners can reach your manager for concerts and press.'
        }
        actionLabel={ui?.artistPageBuilder?.managerContacts?.cta ?? 'Set up manager contacts →'}
        onAction={() => openDashboard('settings', { scrollToManagerContacts: true })}
      />
    </div>
  );
}
