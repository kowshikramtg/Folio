import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, blob } from '../lib/api';
import { useRecorder, useSpeech } from '../lib/voice';
import { Busy, Fail, Icon, Player, Prose } from './ui';
import Visual from './Visual';

export interface Msg {
  id: number; sender_id: number | null; sender: string; channel: string; body: string; audio: boolean;
  extra: any; created_at: string;
}

function VoiceClip({ url }: { url: string }) {
  const [src, setSrc] = useState('');
  const [error, setError] = useState('');
  useEffect(() => () => void (src && URL.revokeObjectURL(src)), [src]);
  if (src) return <audio controls autoPlay src={src} />;
  return (<>
    <button onClick={() => blob(url).then((b) => setSrc(URL.createObjectURL(b))).catch((e) => setError(e.message))}>
      <Icon name="play" /> Voice message
    </button>
    <Fail error={error} />
  </>);
}

function Quiz({ questions, open }: { questions: any[]; open: (s: any) => void }) {
  const [picked, setPicked] = useState<Record<number, number>>({});
  const done = Object.keys(picked).length;
  const right = questions.filter((q, i) => picked[i] === q.answer).length;
  return (
    <ol className="quiz">
      {questions.map((q, i) => (
        <li key={i}>
          <p>{q.question}</p>
          {q.options.map((o: string, k: number) => (
            <button key={k} disabled={i in picked} onClick={() => setPicked({ ...picked, [i]: k })}
              className={i in picked ? (k === q.answer ? 'right' : k === picked[i] ? 'wrong' : '') : ''}>{o}</button>
          ))}
          {i in picked && <small>{q.explanation} <button className="link" onClick={() => open(q.source)}>{q.source.title}{q.source.page ? `, p.${q.source.page} ¶${q.source.paragraph}` : ''}</button></small>}
        </li>
      ))}
      {done === questions.length && <li className="score">Your score: {right} of {questions.length}</li>}
    </ol>
  );
}

/** Conversation list and composer, shared by private chats and rooms. */
export default function Thread({ messages, me, audioUrl, onSend, onVoice, open, roomId, placeholder, header, footer, intro, voice }: {
  messages: Msg[]; me: number; audioUrl: (m: Msg) => string; placeholder: string;
  onSend: (text: string) => Promise<unknown>; onVoice?: (audio: Blob) => Promise<unknown>;
  open?: (source: any) => void; roomId?: number; header?: ReactNode; footer?: ReactNode; intro?: ReactNode;
  voice?: ReturnType<typeof useSpeech>; // the call's shared AI voice, highlighted here too
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<Record<number, number>>({});
  const list = useRef<HTMLDivElement>(null);
  const speech = useSpeech();
  useEffect(() => { list.current!.scrollTop = list.current!.scrollHeight; }, [messages.length]);

  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setError('');
    try { await fn(); return true; } catch (e) { setError((e as Error).message); return false; } finally { setBusy(''); }
  }
  const mic = useRecorder((audio) => void run('Sending voice message…', () => onVoice!(audio)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const value = text.trim();
    if (!value || busy) return;
    setText('');
    if (!(await run('', () => onSend(value)))) setText(value);
  }

  return (
    <div className="chat">
      {header}
      <div className="stream" ref={list}>
        {!messages.length && <div className="intro">{intro}</div>}
        {messages.map((m) => {
          const x = m.extra || {};
          const playing = voice?.id === `ai-${m.id}` ? voice : speech.id === `msg-${m.id}` ? speech : null;
          return (
            <article key={m.id} className={`msg ${m.sender_id === me ? 'mine' : ''} ${m.sender_id === null ? 'folio' : ''}`}>
              <header>
                <b>{m.sender_id === me ? 'You' : m.sender}</b>
                {m.channel === 'ai' && m.sender_id !== null && <em>to Folio</em>}
                <time>{new Date(m.created_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</time>
              </header>
              {x.passage && <button className="passage-ref" onClick={() => open?.(x.passage)}>{x.passage.title} · p.{x.passage.page} ¶{x.passage.paragraph}<span>{x.passage.text}</span></button>}
              {m.audio && <VoiceClip url={audioUrl(m)} />}
              {m.sender_id === null
                ? playing ? <div className="prose">{playing.list.map((s, i) => <span key={i} className={i === playing.index && !playing.loading ? 'speaking' : ''}>{s} </span>)}</div>
                  : <Prose text={m.body} onCite={(r) => { const s = x.sources?.find((q: any) => q.ref === r); if (s) open?.(s); }} />
                : m.body && <p className={m.audio ? 'transcript' : ''}>{m.body}</p>}
              {x.quiz && <Quiz questions={x.quiz} open={(s) => open?.(s)} />}
              {x.visual && <Visual type={x.visual.type} spec={x.visual.spec} />}
              {x.action && (
                <div className="proposal">
                  <strong>{x.action.title}</strong>
                  <blockquote>{x.action.excerpt}</blockquote>
                  <small>From {x.action.from}’s shared note</small>
                  {x.action.done || saved[m.id]
                    ? <p>Saved to notes. {saved[m.id] && <Link to={`/notes/${saved[m.id]}`}>Open it</Link>}</p>
                    : x.action.for === me
                      ? <button className="primary" disabled={!!busy} onClick={() => run('Saving…', async () => {
                          const r = await api(`/rooms/${roomId}/ai/actions/${x.action.id}`, 'POST');
                          setSaved((s) => ({ ...s, [m.id]: r.note_id }));
                        })}>Confirm: save to my notes</button>
                      : <p className="muted">Waiting for the person who asked to confirm.</p>}
                </div>
              )}
              {x.sources?.length > 0 && (
                <div className="sources">{x.sources.map((s: any) => (
                  <button key={s.ref} className="source" onClick={() => open?.(s)}>
                    <b>{s.ref.slice(1)}</b><span>{s.note ? `${s.owner}’s note “${s.title}”` : `${s.title} · p.${s.page} ¶${s.paragraph}`}</span>
                  </button>
                ))}</div>
              )}
              {m.sender_id === null && <footer><button className="link" onClick={() => speech.play(`msg-${m.id}`, [{ text: m.body, language: detect(m.body) }])}>Listen</button></footer>}
            </article>
          );
        })}
      </div>
      <Player speech={speech} />
      {busy && <Busy label={busy} />}
      <Fail error={error || mic.error} />
      {footer}
      <form className={`ask ${mic.recording ? 'recording' : ''}`} onSubmit={submit}>
        <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} aria-label="Message"
          placeholder={mic.recording ? 'Recording… tap to send (29 s max)' : placeholder}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) submit(e); }} />
        {onVoice && (
          <button type="button" className="icon" disabled={!!busy} onClick={() => (mic.recording ? mic.stop() : mic.start())} aria-label="Voice message" title="Record a voice message">
            <Icon name={mic.recording ? 'stop' : 'mic'} />
          </button>
        )}
        <button className="icon solid" disabled={!text.trim() || !!busy} aria-label="Send"><Icon name="send" /></button>
      </form>
    </div>
  );
}

const detect = (t: string) =>
  ([['kn-IN', /[\u0c80-\u0cff]/], ['hi-IN', /[\u0900-\u097f]/], ['ta-IN', /[\u0b80-\u0bff]/], ['te-IN', /[\u0c00-\u0c7f]/],
    ['ml-IN', /[\u0d00-\u0d7f]/], ['bn-IN', /[\u0980-\u09ff]/], ['gu-IN', /[\u0a80-\u0aff]/], ['pa-IN', /[\u0a00-\u0a7f]/], ['od-IN', /[\u0b00-\u0b7f]/]] as const)
    .find(([, re]) => re.test(t))?.[0] ?? 'en-IN';
