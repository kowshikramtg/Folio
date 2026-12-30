import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Thread, { Msg } from '../components/Thread';
import { Busy, Fail, Icon } from '../components/ui';
import { api } from '../lib/api';
import { useEvents, useLive } from '../lib/live';

export default function Messages() {
  const id = Number(useParams().id);
  const [peer, setPeer] = useState<any>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [error, setError] = useState('');
  const { refreshBadge } = useLive();
  const navigate = useNavigate();

  const load = useCallback(() => {
    api(`/social/dm/${id}`).then((r) => { setPeer(r.peer); setMessages(r.messages); refreshBadge(); }).catch((e) => setError(e.message));
  }, [id]);
  useEffect(load, [load]);
  useEvents((e) => {
    if (e.type === 'ready' || (e.type === 'dm' && e.users.includes(id))) load();
    if (e.type === 'presence' && e.user_id === id) setPeer((p: any) => p && { ...p, online: e.online });
  });

  if (!peer) return <main className="studio-load">{error ? <Fail error={error} /> : <Busy label="Opening conversation…" />}</main>;
  const me = messages.find((m) => m.sender_id !== id)?.sender_id ?? -1;
  return (
    <main className="studio dm">
      <section className="sheet reader">
        <div className="tools">
          <button className="icon" onClick={() => navigate('/rooms')} aria-label="Back"><Icon name="back" /></button>
          <h1>{peer.name}<small>{peer.online ? 'Online' : 'Offline'}</small></h1>
        </div>
        <Thread messages={messages} me={me} placeholder={`Message ${peer.name}…`} intro={<p>This conversation is private to the two of you.</p>}
          audioUrl={(m) => `/social/dm/${id}/audio/${m.id}`}
          onSend={(body) => api(`/social/dm/${id}`, 'POST', { body })}
          onVoice={(audio) => { const f = new FormData(); f.append('file', audio, 'voice'); return api(`/social/dm/${id}/voice`, 'POST', f); }} />
      </section>
    </main>
  );
}
