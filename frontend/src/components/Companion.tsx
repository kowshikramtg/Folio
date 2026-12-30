import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import type { Source } from '../lib/types';
import { transcribe, useRecorder, Speech } from '../lib/voice';
import { useLanguage } from '../main';
import { useNavigate } from 'react-router-dom';
import { Busy, Citation, Fail, Icon, Player, Prose, sourceLink } from './ui';

export interface Request {
  key: number; question: string; selection?: string; paragraphId?: number | null; page?: number;
  image?: string; aloud?: boolean;
}
interface Turn {
  id: number; question: string; selection?: string; image?: string; answer?: string;
  sources: Source[]; ahead: Source[]; warning?: string; error?: string;
}

export default function Companion({ documentId, page, speech, request, onSave, placeholder, intro }: {
  documentId?: number; page?: number; speech: Speech; request?: Request | null; placeholder: string; intro: ReactNode;
  onSave?: (turn: { question: string; answer: string; selection?: string; paragraphId?: number | null; sources: Source[] }) => void;
}) {
  const [language] = useLanguage();
  const [turns, setTurns] = useState<(Turn & { paragraphId?: number | null })[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [converse, setConverse] = useState(false);
  const thread = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const counter = useRef(-1);

  useEffect(() => {
    if (!documentId) return;
    api(`/documents/${documentId}/history`).then((h: any[]) =>
      setTurns((now) => [...h.map((e) => ({ ...e, ahead: [] })), ...now])).catch(() => {});
  }, [documentId]);
  useEffect(() => {
    // scroll the thread only (never the window); braces keep the effect from returning a value
    if (turns.length) thread.current!.scrollTop = thread.current!.scrollHeight;
  }, [turns.length, busy]);

  async function ask(r: Omit<Request, 'key'>) {
    setError('');
    speech.stop();
    const temp = counter.current--;
    const history = turns.filter((t) => t.answer).slice(-3).flatMap((t) => [
      { role: 'user', content: t.question }, { role: 'assistant', content: t.answer!.slice(0, 3000) }]);
    setTurns((t) => [...t, { id: temp, question: r.question, selection: r.selection, image: r.image, paragraphId: r.paragraphId, sources: [], ahead: [] }]);
    setBusy(r.image ? 'Looking at the figure…' : 'Thinking with your reading context…');
    try {
      const res = r.image
        ? await api('/ai/figure', 'POST', { document_id: documentId, page: r.page, image: r.image, question: r.question, language })
        : await api('/ai/ask', 'POST', {
            question: r.question, document_id: documentId ?? null, selection: r.selection ?? '',
            paragraph_id: r.paragraphId ?? null, page: r.page ?? page ?? null, language, history, spoken: !!r.aloud });
      setTurns((t) => t.map((x) => (x.id === temp ? { ...x, ...res } : x)));
      if (r.aloud)
        speech.play(`turn-${res.id}`, [
          ...(r.selection ? [{ text: r.selection, language: 'en-IN' }] : []),
          { text: res.answer, language }]);
    } catch (e) {
      setTurns((t) => t.map((x) => (x.id === temp ? { ...x, error: (e as Error).message } : x)));
    } finally {
      setBusy('');
    }
  }

  const lastKey = useRef(0);
  useEffect(() => {
    if (request && request.key !== lastKey.current) {
      lastKey.current = request.key;
      void ask(request);
    }
  }, [request]);

  const mic = useRecorder(async (audio) => {
    setBusy('Listening back with Saaras…');
    try {
      const { transcript } = await transcribe(audio);
      setBusy('');
      if (converse) await ask({ question: transcript, aloud: true });
      else setInput((v) => `${v} ${transcript}`.trim());
    } catch (e) {
      setBusy('');
      setError((e as Error).message);
    }
  });

  function talk(spoken: boolean) {
    if (mic.recording) return mic.stop();
    speech.stop(); // interrupting the voice is just asking again
    setConverse(spoken);
    void mic.start();
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const q = input.trim();
    if (!q || busy) return;
    setInput('');
    void ask({ question: q });
  }

  return (
    <div className="companion">
      <div className="thread" ref={thread}>
        {!turns.length && <div className="intro">{intro}</div>}
        {turns.map((t) => (
          <article key={t.id} className="turn">
            {t.selection && <blockquote>{t.selection.slice(0, 220)}{t.selection.length > 220 && '…'}</blockquote>}
            {t.image && <img className="crop" src={t.image} alt="Selected figure region" />}
            <h3>{t.question}</h3>
            {t.error && <Fail error={t.error} />}
            {t.answer && (speech.id === `turn-${t.id}`
              ? <div className="prose">{speech.list.map((s, i) => <span key={i} className={i === speech.index && !speech.loading ? 'speaking' : ''}>{s} </span>)}</div>
              : <Prose text={t.answer} onCite={(ref) => { const s = t.sources.find((x) => x.ref === ref); if (s) navigate(sourceLink(s)); }} />)}
            {t.sources.length > 0 && <div className="sources">{t.sources.map((s) => <Citation key={s.ref} s={s} />)}</div>}
            {t.ahead.length > 0 && (
              <div className="ahead">
                <p>Related material you haven’t reached yet. Explore it?</p>
                {t.ahead.map((s) => <Citation key={s.ref} s={s} />)}
              </div>
            )}
            {t.warning && <Fail error={t.warning} />}
            {t.answer && (
              <footer>
                <button onClick={() => speech.play(`turn-${t.id}`, [{ text: t.answer!, language }])}>Listen</button>
                {onSave && <button onClick={() => onSave({ question: t.question, answer: t.answer!, selection: t.selection, paragraphId: t.paragraphId, sources: t.sources })}>Save to notes</button>}
              </footer>
            )}
          </article>
        ))}
        {busy && <Busy label={busy} />}
      </div>
      <Player speech={speech} />
      <Fail error={error || mic.error} />
      <form className={`ask ${mic.recording ? 'recording' : ''}`} onSubmit={submit}>
        <textarea rows={2} value={input} onChange={(e) => setInput(e.target.value)} aria-label="Your question"
          placeholder={mic.recording ? (converse ? 'Listening… tap to send' : 'Dictating… tap to stop, then review') : placeholder}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) submit(e); }} />
        <button type="button" className="icon" onClick={() => talk(false)} disabled={!!busy || (mic.recording && converse)} title="Dictate, then review before sending" aria-label="Dictate question">
          <Icon name={mic.recording && !converse ? 'stop' : 'mic'} />
        </button>
        <button type="button" className="icon solid" onClick={() => talk(true)} disabled={!!busy || (mic.recording && !converse)} title="Spoken conversation" aria-label="Spoken conversation">
          <Icon name={mic.recording && converse ? 'stop' : 'wave'} />
        </button>
        <button className="icon" disabled={!input.trim() || !!busy} aria-label="Send"><Icon name="send" /></button>
      </form>
    </div>
  );
}
