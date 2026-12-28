import { useState } from 'react';
import { isConfigured, signIn, signOut, storedToken } from '../google/auth';
import { Planner } from './Planner';

export function App() {
  const [token, setToken] = useState(storedToken);
  const [error, setError] = useState('');

  if (token) {
    return (
      <Planner
        token={token}
        onSignOut={() => {
          signOut();
          setToken(null);
        }}
      />
    );
  }

  return (
    <main className="welcome">
      <h1>Planisteps</h1>
      <p>Plan your trip. Everything is saved in Google Calendar.</p>
      {isConfigured ? (
        <button
          className="primary"
          onClick={() => signIn().then(setToken, (e) => setError(e.message))}
        >
          Sign in with Google
        </button>
      ) : (
        <p className="error">
          Missing Google client ID. Follow the setup steps in README.md, then restart the app.
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </main>
  );
}
