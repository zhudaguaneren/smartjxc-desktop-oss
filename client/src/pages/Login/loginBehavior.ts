import { resolveDirectPostLoginPath } from '../../utils/authRedirect';

export interface LoginEntryState {
  showFooter: boolean;
  sanitizedPath: string;
}

export function resolveLoginEntryState(search: string): LoginEntryState {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const showFooter = params.get('showHint') === '1';

  if (showFooter) {
    params.delete('showHint');
  }

  const nextSearch = params.toString();

  return {
    showFooter,
    sanitizedPath: nextSearch ? `/login?${nextSearch}` : '/login',
  };
}

export function resolvePostLoginPath(path?: string | null): string {
  return resolveDirectPostLoginPath(path, '/dashboard');
}
