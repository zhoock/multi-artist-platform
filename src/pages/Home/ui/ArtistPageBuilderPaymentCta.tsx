import { CreditCard as CreditCardIcon } from 'lucide-react';
import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import {
  ArtistPageBuilderBlock,
  artistPageBuilderBarIconProps,
  useArtistPageBuilderNav,
} from '@shared/ui/artistPageBuilder';

/** Shown in the headline archive slot when owner builder needs payment setup. */
export function ArtistPageBuilderPaymentCta() {
  const { lang } = useLang();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const copy = ui?.artistPageBuilder?.payment;
  const { openDashboard } = useArtistPageBuilderNav();

  return (
    <ArtistPageBuilderBlock
      layout="bar"
      className="artist-page-builder-block--headline-inline"
      icon={<CreditCardIcon {...artistPageBuilderBarIconProps()} />}
      title={copy?.text ?? 'Connect payments'}
      actionLabel={copy?.cta ?? 'Set up payments'}
      onAction={() => openDashboard('payment-settings')}
    />
  );
}

export default ArtistPageBuilderPaymentCta;
