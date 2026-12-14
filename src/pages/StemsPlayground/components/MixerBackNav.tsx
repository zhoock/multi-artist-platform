// src/pages/StemsPlayground/components/MixerBackNav.tsx
import type { ReactNode } from 'react';
import { ChevronLeft as ChevronLeftIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

type MixerBackNavProps = {
  ariaLabel: string;
  /** Контекст уровня: название и метаданные (год, кол-во треков, длительность). */
  children: ReactNode;
} & ({ onBack: () => void; to?: never } | { to: string; onBack?: never });

/** Кнопка или ссылка возврата с хлебной крошкой целевого уровня микшера. */
export function MixerBackNav({ ariaLabel, children, onBack, to }: MixerBackNavProps) {
  const content = (
    <>
      <ChevronLeftIcon className="mixer-back__icon" aria-hidden strokeWidth={2} />
      <span className="mixer-back__crumb">{children}</span>
    </>
  );

  if (to) {
    return (
      <Link to={to} className="mixer-back" aria-label={ariaLabel}>
        {content}
      </Link>
    );
  }

  return (
    <button type="button" className="mixer-back" onClick={onBack} aria-label={ariaLabel}>
      {content}
    </button>
  );
}
