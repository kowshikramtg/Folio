import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Preview, { Target } from '../components/Preview';
import Thread, { Msg } from '../components/Thread';
import { Busy, Fail, Icon, Player } from '../components/ui';
import { api } from '../lib/api';
import { useEvents, useLive } from '../lib/live';
import { transcribe, useRecorder } from '../lib/voice';
import { useLanguage } from '../main';

function CallBar({ roomId }: { roomId: number }) {
  const { call, aiVoice } = useLive();
  const [language] = useLanguage();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const inCall = call.room === roomId;
  const people = call.rosters[roomId] ?? [];
  const mic = useRecorder(async (audio) => {
    setError('');
    try {
      setBusy('Hearing your question…');
      const { transcript } = await transcribe(audio);
      setBusy('Folio is answering the call…');
      await api(`/rooms/${roomId}/ai`, 'POST', { question: transcript, language, spoken: true });
    } catch (e) { setError((e as Error).message); }
    setBusy('');
  });
  return (
    <div className={`callbar ${inCall ? 'live' : ''}`}>
      <div className="row">
        {!inCall ? (<>
          <span>{people.length ? `${people.length} in the voice call` : 'Voice call'}</span>
          <button className="primary" disabled={call.joining} onClick={() => call.join(roomId)}>{call.joining ? 'Joining…' : 'Join call'}</button>
        </>) : (<>
          <button onClick={call.toggleMute} aria-pressed={call.muted} className={call.muted ? 'recording' : ''}><Icon name="mic" /> {call.muted ? 'Unmute' : 'Mute'}</button>
          <button onClick={() => { if (mic.recording) return mic.stop(); call.hush(); void mic.start(); }} disabled={!!busy} className={mic.recording ? 'recording' : ''}>
            <Icon name={mic.recording ? 'stop' : 'wave'} /> {mic.recording ? 'Send question' : 'Ask Folio'}
          </button>
          {aiVoice.id && <button onClick={call.hush}>Stop Folio</button>}
          <button className="danger" onClick={call.leave}>Leave call</button>
        </>)}
      </div>
      {people.length > 0 && (
        <ul className="participants">
          {people.map((p) => {
            const state = call.states[p.peer];
            return (
              <li key={p.peer} className={call.speaking.has(p.peer) ? 'speaking-now' : ''} data-state={state ?? ''}>
                {p.peer === call.peer ? 'You' : p.name}
                <small>{p.muted ? 'muted' : call.speaking.has(p.peer) ? 'speaking' : inCall && p.peer !== call.peer && state !== 'connected' ? (state ?? 'connecting') : ''}</small>
              </li>
            );
          })}
          {inCall && <li className={aiVoice.id ? 'speaking-now' : ''}>Folio<small>{aiVoice.id ? 'speaking' : busy ? 'thinking' : 'listens when asked'}</small></li>}
        </ul>
      )}
      {inCall && <Player speech={aiVoice} />}
      {busy && <Busy label={busy} />}
      <Fail error={error || mic.error || call.error} />
    </div>
  );
}

export default function Room() {
  const roomId = Number(useParams().id);
  const navigate = useNavigate();
  const [language] = useLanguage();
  const { connected, refreshBadge, call, aiVoice } = useLive();
  const [room, setRoom] = useState<any>(null);
  const [me, setMe] = useState(0);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [mode, setMode] = useState<'chat' | 'ai'>('chat');
  const [tab, setTab] = useState<'resources' | 'members' | 'search'>('resources');
  const [panel, setPanel] = useState(window.innerWidth > 900);
  const [preview, setPreview] = useState<Target | null>(null);
  const [passage, setPassage] = useState<{ share_id: number; paragraph_id: number; label: string } | null>(null);
  const [thinking, setThinking] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [mine, setMine] = useState<{ docs: any[]; notes: any[]; friends: any[] }>({ docs: [], notes: [], friends: [] });
  const [results, setResults] = useState<any>(null);

  const loadRoom = useCallback(() => {
    api(`/rooms/${roomId}`).then((r) => { setRoom(r); call.seed(roomId, r.call); }).catch(() => navigate('/rooms'));
  }, [roomId]);
  const loadMessages = useCallback(() => {
    api<Msg[]>(`/rooms/${roomId}/messages`).then((m) => { setMessages(m); refreshBadge(); }).catch(() => {});
  }, [roomId]);
  const loadMine = useCallback(() => {
    Promise.all([api<any[]>('/documents'), api<any[]>('/notes'), api('/social/friends'), api('/auth/me')])
      .then(([docs, notes, s, who]) => { setMine({ docs, notes, friends: s.friends }); setMe(who.id); }).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { loadRoom(); loadMessages(); loadMine(); }, [roomId]);
  // documents shared straight after upload are still being processed: poll until ready
  useEffect(() => {
    if (!room?.shares.some((s: any) => s.kind === 'document' && (s.status === 'processing' || (s.status === 'ready' && !s.indexed)))) return;
    const t = setTimeout(loadRoom, 3000);
    return () => clearTimeout(t);
  }, [room]);
  useEvents((e) => {
    if (e.type === 'ready') { loadRoom(); loadMessages(); }
    if (e.room_id !== roomId) return;
    if (e.type === 'room') { loadRoom(); loadMessages(); }
    if (e.type === 'room.message') {
      setMessages((m) => (m.some((x) => x.id === e.message.id) ? m : [...m, e.message]));
      api(`/rooms/${roomId}/messages`).then(setMessages).then(refreshBadge).catch(() => {});
    }
    if (e.type === 'room.thinking') setThinking(e.on);
  });

  async function act(fn: () => Promise<unknown>, label = '') {
    setError('');
    setBusy(label);
    try { await fn(); loadRoom(); loadMine(); } catch (e) { setError((e as Error).message); }
    setBusy('');
  }
  const share = (body: object) => act(() => api(`/rooms/${roomId}/shares`, 'POST', body));
  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    await act(async () => {
      const d = await api('/documents', 'POST', form);
      await api(`/rooms/${roomId}/shares`, 'POST', { document_id: d.id });
    }, 'Uploading and sharing…');
  }
  async function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get('q'));
    await act(async () => setResults(await api(`/rooms/${roomId}/search?q=${encodeURIComponent(q)}`)));
  }
  const openSource = (s: any) => setPreview({ share_id: s.share_id, paragraph_id: s.paragraph_id });

  if (!room) return <main className="studio-load"><Busy label="Opening the room…" /></main>;
  const manage = room.role !== 'member';
  const forAi = room.shares.filter((s: any) => s.for_ai);
  const shown = mode === 'ai' ? messages : messages.filter((m) => m.channel === 'chat');

  return (
    <main className={`studio room ${panel ? 'with-panel' : ''}`}>
      <section className="sheet reader">
        <div className="tools">
          <button className="icon" onClick={() => navigate('/rooms')} aria-label="Back to study rooms"><Icon name="back" /></button>
          <h1>{room.name}<small>{connected ? `${room.members.length} member${room.members.length === 1 ? '' : 's'}` : 'Reconnecting…'}</small></h1>
          <div className="modes" role="tablist">
            <button role="tab" aria-selected={mode === 'chat'} onClick={() => setMode('chat')}>Together</button>
            <button role="tab" aria-selected={mode === 'ai'} onClick={() => setMode('ai')}>With Folio AI</button>
          </div>
          <button className={`icon ${panel ? 'on' : ''}`} onClick={() => setPanel(!panel)} aria-label="Resources and members"><Icon name="panel" /></button>
        </div>
        <CallBar roomId={roomId} />
        {mode === 'ai' && (
          <p className="hint">Folio can see {forAi.length ? forAi.map((s: any) => s.title).join(', ') : 'no documents or notes yet'} and this room’s discussion. Everyone here sees its answers.</p>
        )}
        <Thread messages={shown} me={me} roomId={roomId} open={openSource} voice={aiVoice}
          placeholder={mode === 'ai' ? 'Ask Folio: explain, summarise, test us…' : 'Message the room…'}
          audioUrl={(m) => `/rooms/${roomId}/audio/${m.id}`}
          intro={mode === 'ai'
            ? <><p>Share documents or notes, then ask. For example:</p><p className="muted">“Create a 10-question test from the shared documents.” · “Summarise today’s discussion.” · “Copy the part about … from Ravi’s note into my notes.”</p></>
            : <p>Study together. Messages here are not sent to the AI unless someone later asks it about the discussion.</p>}
          footer={<>
            {thinking && <Busy label="Folio is reading the shared material…" />}
            {mode === 'chat' && passage && <p className="attach">About {passage.label}<button className="icon" onClick={() => setPassage(null)} aria-label="Remove passage"><Icon name="x" /></button></p>}
          </>}
          onSend={async (body) => {
            if (mode === 'ai') return api(`/rooms/${roomId}/ai`, 'POST', { question: body, language });
            await api(`/rooms/${roomId}/messages`, 'POST', { body, passage: passage && { share_id: passage.share_id, paragraph_id: passage.paragraph_id } });
            setPassage(null);
          }}
          onVoice={mode === 'chat'
            ? (audio) => { const f = new FormData(); f.append('file', audio, 'voice'); return api(`/rooms/${roomId}/voice`, 'POST', f); }
            : async (audio) => { const { transcript } = await transcribe(audio); return api(`/rooms/${roomId}/ai`, 'POST', { question: transcript, language }); }} />
      </section>

      <aside className="sheet side" hidden={!panel}>
        <div className="tabs" role="tablist">
          {([['resources', 'Shared'], ['members', 'Members'], ['search', 'Search']] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>
          ))}
          <button className="icon close" onClick={() => setPanel(false)} aria-label="Close panel"><Icon name="x" /></button>
        </div>
        <Fail error={error} />
        {busy && <Busy label={busy} />}
        {tab === 'resources' && (
          <div className="tab scroll">
            {!room.shares.length && <p className="intro">Nothing shared yet. Only what you share here is visible to the room.</p>}
            {room.shares.map((s: any) => (
              <div key={s.id} className="resource">
                <button className="link" onClick={() => setPreview({ share_id: s.id })} disabled={s.kind === 'document' && s.status !== 'ready'}>{s.title}</button>
                <small>{s.kind} · {s.owner}{s.kind === 'document' && (s.status !== 'ready' ? ` · ${s.status}` : !s.indexed ? ' · indexing' : ` · ${s.pages} p.`)}</small>
                <label><input type="checkbox" checked={s.for_ai} onChange={() => act(() => api(`/rooms/${roomId}/shares/${s.id}`, 'PATCH', { for_ai: !s.for_ai }))} /> Folio may use it</label>
                {(s.owner_id === me || manage) && <button className="icon" aria-label={`Stop sharing ${s.title}`} onClick={() => act(() => api(`/rooms/${roomId}/shares/${s.id}`, 'DELETE'))}><Icon name="x" /></button>}
              </div>
            ))}
            {room.can_share ? (
              <div className="adders">
                <label className="primary file">Upload and share<input type="file" accept=".pdf,.png,.jpg,.jpeg,.txt,.md" onChange={upload} disabled={!!busy} /></label>
                <select value="" aria-label="Share from my library" onChange={(e) => e.target.value && share({ document_id: Number(e.target.value) })}>
                  <option value="">Share from my library…</option>
                  {mine.docs.filter((d) => !room.shares.some((s: any) => s.document_id === d.id)).map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                </select>
                <select value="" aria-label="Share one of my notes" onChange={(e) => e.target.value && share({ note_id: Number(e.target.value) })}>
                  <option value="">Share one of my notes…</option>
                  {mine.notes.filter((n) => !room.shares.some((s: any) => s.note_id === n.id)).map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
                </select>
              </div>
            ) : <p className="muted">Sharing has been turned off for you in this room.</p>}
          </div>
        )}
        {tab === 'members' && (
          <div className="tab scroll">
            <h4>Invitation code</h4>
            <p className="code">{room.code}<button className="link" onClick={() => navigator.clipboard.writeText(room.code)}>Copy</button>
              {room.role === 'owner' && <button className="link" onClick={() => act(() => api(`/rooms/${roomId}/code`, 'POST'))}>New code</button>}</p>
            {mine.friends.filter((f) => !room.members.some((m: any) => m.id === f.id)).length > 0 && <h4>Invite a friend</h4>}
            {mine.friends.filter((f) => !room.members.some((m: any) => m.id === f.id)).map((f) => (
              <div key={f.id} className="person"><span>{f.name}</span><button onClick={() => act(() => api(`/rooms/${roomId}/invite/${f.id}`, 'POST'))}>Invite</button></div>
            ))}
            <h4>Members</h4>
            {room.members.map((m: any) => (
              <div key={m.id} className="person">
                <span>{m.name}{m.id === me ? ' (you)' : ''}<small>{m.role}{!m.can_share && ' · cannot share'}</small></span>
                {m.id !== me && manage && m.role !== 'owner' && (<>
                  {room.role === 'owner' && <button className="link" onClick={() => act(() => api(`/rooms/${roomId}/members/${m.id}`, 'PATCH', { role: m.role === 'moderator' ? 'member' : 'moderator' }))}>{m.role === 'moderator' ? 'Demote' : 'Make moderator'}</button>}
                  <button className="link" onClick={() => act(() => api(`/rooms/${roomId}/members/${m.id}`, 'PATCH', { can_share: !m.can_share }))}>{m.can_share ? 'Block sharing' : 'Allow sharing'}</button>
                  {(room.role === 'owner' || m.role === 'member') && <button className="link danger" onClick={() => confirm(`Remove ${m.name}? Their shared items leave too.`) && act(() => api(`/rooms/${roomId}/members/${m.id}`, 'DELETE'))}>Remove</button>}
                </>)}
              </div>
            ))}
            <button className="danger leave" onClick={() => confirm('Leave this room? Your shared items are removed. If you are the last member, the room and its messages are deleted.') && api(`/rooms/${roomId}/members/${me}`, 'DELETE').then(() => { if (call.room === roomId) call.leave(); navigate('/rooms'); }).catch((e) => setError(e.message))}>Leave room</button>
          </div>
        )}
        {tab === 'search' && (
          <div className="tab scroll">
            <form onSubmit={search} className="search"><Icon name="search" /><input name="q" placeholder="Messages and shared items" minLength={2} aria-label="Search this room" /></form>
            {results && (<>
              <h4>Shared resources</h4>
              {!results.resources.length && <p className="muted">No match.</p>}
              {results.resources.map((r: any, i: number) => <button key={i} className="note-line" onClick={() => openSource(r)}><span><strong>{r.title}{r.page ? ` · p.${r.page} ¶${r.paragraph}` : ''}</strong><br />{r.text}</span></button>)}
              <h4>Messages</h4>
              {!results.messages.length && <p className="muted">No match.</p>}
              {results.messages.map((m: any) => <div key={m.id} className="note-line"><span><strong>{m.sender}</strong> · {new Date(m.created_at).toLocaleDateString()}<br />{m.body.slice(0, 200)}</span></div>)}
            </>)}
          </div>
        )}
      </aside>
      {preview && <Preview roomId={roomId} target={preview} me={me} onClose={() => setPreview(null)}
        onDiscuss={(p) => { setPassage(p); setMode('chat'); setPreview(null); if (window.innerWidth <= 900) setPanel(false); }} />}
    </main>
  );
}
