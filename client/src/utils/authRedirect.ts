export interface PostLoginLocationState {
  from?: {
    pathname?: string | null;
  } | null;
}

const DEFAULT_POST_LOGIN_PATH = '/dashboard';
const INVALID_POST_LOGIN_PATHS = new Set(['/', '/login', '/customer-login']);

function normalizePostLoginPath(path?: string | null) {
  if (typeof path !== 'string') {
    return null;
  }

  const trimmedPath = path.trim();

  if (!trimmedPath || !trimmedPath.startsWith('/') || trimmedPath.startsWith('//')) {
    return null;
  }

  const [pathname] = trimmedPath.split(/[?#]/, 1);

  if (!pathname || INVALID_POST_LOGIN_PATHS.has(pathname)) {
    return null;
  }

  return trimmedPath;
}

export const resolveDirectPostLoginPath = (
  path: string | null | undefined,
  defaultHomePage: string = DEFAULT_POST_LOGIN_PATH,
) => {
  return (
    normalizePostLoginPath(path)
    || normalizePostLoginPath(defaultHomePage)
    || DEFAULT_POST_LOGIN_PATH
  );
};

export const resolvePostLoginPath = (
  locationState: PostLoginLocationState | null | undefined,
  defaultHomePage: string,
) => {
  return resolveDirectPostLoginPath(locationState?.from?.pathname, defaultHomePage);
};
