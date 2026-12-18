import type { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import type { ArtistContactManagerModalLabels } from '../ui/ArtistContactManagerModal';

type UiDictionary = ReturnType<typeof selectUiDictionaryFirst>;

export function buildArtistContactManagerModalLabels(
  ui: UiDictionary | undefined
): ArtistContactManagerModalLabels {
  return {
    title: ui?.artistContactManager?.title ?? 'Связаться с менеджером',
    description:
      ui?.artistContactManager?.description ??
      'По вопросам концертов, сотрудничества, прессы и другим предложениям.',
    telegram: ui?.artistContactManager?.telegram ?? 'Telegram',
    email: ui?.artistContactManager?.email ?? 'Email',
    close: ui?.albumComments?.cancel ?? ui?.buttons?.cancel ?? 'Close',
    emailCopied: ui?.artistContactManager?.emailCopied ?? 'Email скопирован',
    openTelegram: ui?.artistContactManager?.openTelegram ?? 'Открыть Telegram',
    copyEmail: ui?.artistContactManager?.copyEmail ?? 'Скопировать email',
  };
}
