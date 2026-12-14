import type { AccountType } from '@shared/lib/accountType';
import type { selectUiDictionaryFirst } from '@shared/model/uiDictionary';

export type AuthPageHeaderScreen =
  | { kind: 'login' }
  | { kind: 'forgot'; phase: 'form' | 'sent' }
  | { kind: 'register-role' }
  | { kind: 'register-form'; accountType: AccountType };

type UiSlice = ReturnType<typeof selectUiDictionaryFirst>;

/** Screen title copy aligned with auth form components (single source for modal header). */
export function resolveAuthPageHeaderTitle(
  lang: string,
  ui: UiSlice | undefined,
  screen: AuthPageHeaderScreen
): string {
  const en = lang !== 'ru';

  if (screen.kind === 'login') {
    return ui?.auth?.login?.title ?? (en ? 'Sign in' : 'Вход');
  }

  if (screen.kind === 'forgot') {
    const fp = ui?.auth?.forgotPassword;
    if (screen.phase === 'sent') {
      return fp?.sentTitle ?? (en ? 'Check your email' : 'Проверьте почту');
    }
    return fp?.title ?? (en ? 'Reset password' : 'Сброс пароля');
  }

  if (screen.kind === 'register-role') {
    const reg = ui?.auth?.register;
    return reg?.welcomeTitle ?? (en ? 'Welcome' : 'Добро пожаловать');
  }

  const reg = ui?.auth?.register;
  const isArtist = screen.accountType === 'artist';
  if (en) {
    return reg?.title ?? (isArtist ? 'Artist registration' : 'Listener registration');
  }
  return reg?.title ?? (isArtist ? 'Регистрация артиста' : 'Регистрация слушателя');
}
