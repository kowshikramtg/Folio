import { FormEvent, useState } from 'react';
import { Fail } from '../components/ui';
import { api, token } from '../lib/api';

export default function Auth({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await api(`/auth/${mode}`, 'POST', Object.fromEntries(new FormData(e.currentTarget)));
      token.set(res.token);
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <section>
        <h1>Folio</h1>
        <p className="creed">Read. Understand.<br /><mark>Connect.</mark> Remember.</p>
        <p>A reading studio that knows what you have actually read, explains it in your language, and never pretends you know something you haven’t reached.</p>
      </section>
      <form onSubmit={submit} className="sheet">
        <h2>{mode === 'login' ? 'Return to your desk' : 'Set up your desk'}</h2>
        {mode === 'register' && <label>Name<input name="name" required autoComplete="name" /></label>}
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required minLength={6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
        <Fail error={error} />
        <button className="primary" disabled={busy}>{busy ? 'One moment…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
        <button type="button" className="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>
          {mode === 'login' ? 'New here? Create an account' : 'I already have an account'}
        </button>
      </form>
    </main>
  );
}
