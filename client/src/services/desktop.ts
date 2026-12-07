import type { LocalPasswordActions } from '../pages/Login/LocalPasswordForm';

type PasswordInput = Parameters<LocalPasswordActions['submit']>[0];
export interface DesktopBridge {
  setupState(): Promise<'setup-required' | 'ready'>;
  setup(input: PasswordInput): ReturnType<LocalPasswordActions['submit']>;
  resetPassword(input: PasswordInput): ReturnType<LocalPasswordActions['submit']>;
  savePdf(): Promise<{ status: 'saved' | 'cancelled' }>;
}

export function getDesktopBridge(): DesktopBridge | undefined {
  return (window as Window & { smartjxcDesktop?: DesktopBridge }).smartjxcDesktop;
}
