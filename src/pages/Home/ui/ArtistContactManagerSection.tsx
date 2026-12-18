import { useEffectiveSearchParams } from '@shared/lib/hooks/useEffectiveLocation';
import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { shouldShowArtistPageBuilderBlock } from '@shared/lib/artistPageBuilder';
import { useArtistPageBuilder } from '@shared/lib/hooks/useArtistPageBuilder';
import { ArtistPageBuilderBlock, useArtistPageBuilderNav } from '@shared/ui/artistPageBuilder';
import { Mail as MailIcon } from 'lucide-react';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import { usePublicArtistManagerContacts } from '@features/artistContactManager';
import sectionStyles from './ArtistContactManagerSection.module.scss';

export function ArtistContactManagerSection() {
  const { lang } = useLang();
  const [searchParams] = useEffectiveSearchParams();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const artistSlug = searchParams.get('artist')?.trim() ?? '';
  const isArtistPage = artistSlug.length > 0;
  const { builderVisibility, isOwner } = useArtistPageBuilder(artistSlug);
  const { openDashboard } = useArtistPageBuilderNav();

  const { managerContactsResolved, hasManagerContacts } = usePublicArtistManagerContacts();

  const showContactBuilder =
    managerContactsResolved &&
    isArtistPage &&
    isOwner &&
    shouldShowArtistPageBuilderBlock(builderVisibility, !hasManagerContacts);

  if (!isArtistPage || !managerContactsResolved || !showContactBuilder) {
    return null;
  }

  const sectionLabel =
    ui?.artistPageBuilder?.managerContacts?.title ?? 'Manager contacts for your audience';

  return (
    <section
      id="contact-manager"
      className={`${sectionStyles.section} main-background`}
      aria-label={sectionLabel}
    >
      <div className="wrapper">
        <div className={sectionStyles.sectionManagerBuilder}>
          <ArtistPageBuilderBlock
            layout="section"
            className="artist-page-builder-block--compact"
            icon={
              <MailIcon {...dashboardActionIconProps({ size: 18, strokeWidth: 1.5 })} aria-hidden />
            }
            title={
              ui?.artistPageBuilder?.managerContacts?.title ??
              'Add manager contacts for your audience'
            }
            description={
              ui?.artistPageBuilder?.managerContacts?.text ??
              'Add Telegram and email so listeners can reach your manager for concerts and press.'
            }
            actionLabel={ui?.artistPageBuilder?.managerContacts?.cta ?? 'Set up manager contacts →'}
            onAction={() => openDashboard('settings', { scrollToManagerContacts: true })}
          />
        </div>
      </div>
    </section>
  );
}
