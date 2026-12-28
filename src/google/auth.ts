const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
// calendar: create trip calendars and edit their events.
// drive.file only covers the files and folders this app creates.
const SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/drive.file',
];
// Bump when SCOPES changes, so older tokens are not reused.
const KEY = 'planisteps.token.v2';

export const isConfigured = Boolean(CLIENT_ID);

export function storedToken(): string | null {
  const raw = sessionStorage.getItem(KEY);
  if (!raw) return null;
  const { token, expiresAt } = JSON.parse(raw);
  return Date.now() < expiresAt ? token : null;
}

export function signOut() {
  sessionStorage.removeItem(KEY);
}

export function signIn(): Promise<string> {
  return new Promise((resolve, reject) => {
    const google = (window as any).google;
    if (!google) return reject(new Error('Google sign-in is still loading, try again.'));
    google.accounts.oauth2
      .initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPES.join(' '),
        callback: (res: any) => {
          if (res.error) return reject(new Error(res.error_description ?? res.error));
          // Users can untick permissions on the consent screen.
          if (!google.accounts.oauth2.hasGrantedAllScopes(res, ...SCOPES)) {
            return reject(new Error('Please allow both Calendar and Drive access.'));
          }
          const expiresAt = Date.now() + (Number(res.expires_in) - 60) * 1000;
          sessionStorage.setItem(KEY, JSON.stringify({ token: res.access_token, expiresAt }));
          resolve(res.access_token);
        },
        error_callback: (err: any) => reject(new Error(err.message ?? 'Sign-in cancelled.')),
      })
      .requestAccessToken();
  });
}
