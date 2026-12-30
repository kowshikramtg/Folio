import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Busy, Fail, Icon } from '../components/ui';
import { api } from '../lib/api';
import { useEvents } from '../lib/live';

export default function Rooms() {
  const [rooms, setRooms] = useState<any[] | null>(null);
  const [social, setSocial] = useState<any>(null);
  const [found, setFound] = useState<any[] | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const load = useCallback(() => {
    Promise.all([api<any[]>('/rooms'), api('/social/friends')]).then(([r, s]) => { setRooms(r); setSocial(s); }).catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  useEvents((e) => ['ready', 'dm', 'room', 'room.message', 'friends', 'presence', 'call.roster'].includes(e.type) && load());
  useEffect(() => {
    if (q.trim().length < 2) return setFound(null);
    const t = setTimeout(() => api<any[]>(`/social/search?q=${encodeURIComponent(q.trim())}`).then(setFound).catch((e) => setError(e.message)), 300);
    return () => clearTimeout(t);
  }, [q, social]);

  async function act(fn: () => Promise<any>) {
    setError('');
    try { const r = await fn(); load(); return r; } catch (e) { setError((e as Error).message); }
  }
  async function form(e: FormEvent<HTMLFormElement>, path: string, field: string) {
    e.preventDefault();
    const value = String(new FormData(e.currentTarget).get(field)).trim();
    if (!value) return;
    const r = await act(() => api(path, 'POST', { [field]: value }));
    if (r) navigate(`/rooms/${r.id}`);
  }

  return (
    <main className="desk">
      <div>
        <div className="bar"><h1>Study rooms</h1></div>
        <Fail error={error} />
        <div className="doors">
          <form className="sheet" onSubmit={(e) => form(e, '/rooms', 'name')}>
            <h2>Start a room</h2>
            <input name="name" placeholder="e.g. Semester revision" maxLength={80} aria-label="Room name" required />
            <button className="primary">Create room</button>
          </form>
          <form className="sheet" onSubmit={(e) => form(e, '/rooms/join', 'code')}>
            <h2>Join with a code</h2>
            <input name="code" placeholder="8-character invitation code" maxLength={12} aria-label="Invitation code" required />
            <button>Join room</button>
          </form>
        </div>
        <h2 className="section">My rooms</h2>
        {!rooms ? <Busy label="Finding your rooms…" /> : !rooms.length ? <p>No rooms yet. Create one, or ask a friend for their code.</p> : (
          <ul className="roomlist">
            {rooms.map((r) => (
              <li key={r.id}><Link to={`/rooms/${r.id}`} className="sheet">
                <h3>{r.name}</h3>
                <p>{r.members} member{r.members === 1 ? '' : 's'} · you are {r.role === 'owner' ? 'the owner' : `a ${r.role}`}</p>
                {r.in_call > 0 && <p className="live">● {r.in_call} in a call</p>}
                {r.unread > 0 && <span className="count">{r.unread}</span>}
              </Link></li>
            ))}
          </ul>
        )}
      </div>
      <aside className="sheet side people">
        <h2>Friends</h2>
        <label className="search"><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find by name or exact email" /></label>
        <div className="scroller">
          {found && (<>
            <h4>Search results</h4>
            {!found.length && <p className="muted">Nobody found.</p>}
            {found.map((p) => (
              <div key={p.id} className="person">
                <span>{p.name}<small>{p.handle}</small></span>
                {p.state === 'none' && <button onClick={() => act(() => api(`/social/friends/${p.id}`, 'POST'))}>Send request</button>}
                {p.state === 'sent' && <small>Request sent</small>}
                {p.state === 'received' && <button onClick={() => act(() => api(`/social/friends/${p.id}`, 'POST'))}>Accept</button>}
                {p.state === 'friends' && <Link to={`/messages/${p.id}`}>Message</Link>}
              </div>
            ))}
          </>)}
          {social?.incoming.length > 0 && <h4>Requests</h4>}
          {social?.incoming.map((p: any) => (
            <div key={p.id} className="person">
              <span>{p.name}<small>{p.handle}</small></span>
              <button onClick={() => act(() => api(`/social/friends/${p.id}`, 'POST'))}>Accept</button>
              <button className="link" onClick={() => act(() => api(`/social/friends/${p.id}`, 'DELETE'))}>Reject</button>
            </div>
          ))}
          <h4>Conversations</h4>
          {social && !social.friends.length && <p className="muted">Add a friend to start a private conversation.</p>}
          {social?.friends.map((p: any) => (
            <div key={p.id} className="person">
              <Link to={`/messages/${p.id}`}>
                <i className={p.online ? 'dot on' : 'dot'} title={p.online ? 'Online' : 'Offline'} />
                <span>{p.name}<small>{p.last ?? (p.online ? 'Online' : 'Offline')}</small></span>
              </Link>
              {p.unread > 0 && <span className="count">{p.unread}</span>}
              <button className="icon" aria-label={`Remove ${p.name}`} onClick={() => confirm(`Remove ${p.name} from your friends?`) && act(() => api(`/social/friends/${p.id}`, 'DELETE'))}><Icon name="x" /></button>
            </div>
          ))}
          {social?.outgoing.length > 0 && <p className="muted">Waiting for: {social.outgoing.map((p: any) => p.name).join(', ')}</p>}
        </div>
      </aside>
    </main>
  );
}
