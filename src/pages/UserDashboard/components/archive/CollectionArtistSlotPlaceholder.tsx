import { Plus as PlusIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';

type Props = {
  label: string;
  ariaLabel?: string;
};

export function CollectionArtistSlotPlaceholder({ label, ariaLabel }: Props) {
  const navigate = useNavigate();

  return (
    <div className="collection__artist-card-wrap">
      <button
        type="button"
        className="collection__artist-slot"
        aria-label={ariaLabel ?? label}
        onClick={() => navigate('/')}
      >
        <span className="collection__artist-slot-icon" aria-hidden>
          <PlusIcon {...dashboardActionIconProps()} />
        </span>
        <span className="collection__artist-slot-label">{label}</span>
      </button>
    </div>
  );
}
