import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Busy, Citation, Fail, Icon, Player, Prose } from '../components/ui';
import { api } from '../lib/api';
import type { Source } from '../lib/types';
import { transcribe, useRecorder, useSpeech } from '../lib/voice';
import { useLanguage } from '../main';

interface Question {
  id: number; prompt: string; language: string; answer: string | null;
  feedback: null | { conceptual: number; accuracy: number; completeness: number; verdict: string; misconceptions: string[]; missing_concepts: string[]; correction: string; revision: string; evidence: Source[]; ahead: Source[] };
  source: { document_id: number; document: string; paragraph_id: number; page: number; paragraph: number };
}

function Card({ q, onUpdate, speech }: { q: Question; onUpdate: (q: Question) => void; speech: ReturnType<typeof useSpeech> }) {
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const mic = useRecorder(async (a) => {
    setBusy('Transcribing…');
    try { const r = await transcribe(a); setAnswer((v) => `${v} ${r.transcript}`.trim()); }
    catch (e) { setError((e as Error).message); }
    setBusy('');
  });
  async function submit() {
    setBusy('Sarvam 105B is assessing your answer…');
    setError('');
    try { onUpdate(await api(`/checks/${q.id}/answer`, 'POST', { answer })); }
    catch (e) { setError((e as Error).message); }
    setBusy('');
  }
  const f = q.feedback;
  return (
    <article className="sheet question">
      <header>
        <h3>{q.prompt}</h3>
        <button className="icon" onClick={() => speech.play(`q${q.id}`, [{ text: q.prompt, language: q.language }])} aria-label="Hear the question"><Icon name="wave" /></button>
      </header>
      {!f ? (
        <>
          <textarea rows={4} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Answer in your own words. You can speak and then edit." />
          <div className="actions">
            <button onClick={() => (mic.recording ? mic.stop() : (speech.stop(), mic.start()))} className={mic.recording ? 'recording' : ''} disabled={!!busy}>
              <Icon name={mic.recording ? 'stop' : 'mic'} /> {mic.recording ? 'Stop' : 'Speak answer'}
            </button>
            <button className="primary" disabled={!answer.trim() || !!busy} onClick={submit}>Check my answer</button>
          </div>
        </>
      ) : (
        <>
          <blockquote>{q.answer}</blockquote>
          <dl className="scores">
            {([['Concept', f.conceptual], ['Accuracy', f.accuracy], ['Completeness', f.completeness]] as const).map(([k, v]) => (
              <div key={k}><dt>{k}</dt><dd aria-label={`${v} of 5`}>{[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= v ? 'on' : ''} />)}</dd></div>
            ))}
          </dl>
          <Prose text={f.verdict} />
          {f.misconceptions.length > 0 && <><h4>Misconceptions</h4><ul>{f.misconceptions.map((m, i) => <li key={i}>{m}</li>)}</ul></>}
          {f.missing_concepts.length > 0 && <><h4>Missing</h4><ul>{f.missing_concepts.map((m, i) => <li key={i}>{m}</li>)}</ul></>}
          {f.correction && <><h4>A better answer</h4><Prose text={f.correction} /></>}
          {f.revision && <><h4>Revise next</h4><Prose text={f.revision} /></>}
          <h4>Evidence</h4>
          <div className="sources">{f.evidence.map((s, i) => <Citation key={i} s={s} />)}</div>
          {f.ahead.length > 0 && <div className="ahead"><p>Further reading you haven’t reached yet</p>{f.ahead.map((s, i) => <Citation key={i} s={s} />)}</div>}
        </>
      )}
      {busy && <Busy label={busy} />}
      <Fail error={error || mic.error} />
      <Link className="muted" to={`/read/${q.source.document_id}?p=${q.source.paragraph_id}`}>From {q.source.document}, p.{q.source.page} ¶{q.source.paragraph}</Link>
    </article>
  );
}

export default function Check() {
  const [language] = useLanguage();
  const [scope, setScope] = useState<{ document_id: number; title: string; studied: number }[] | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [count, setCount] = useState(3);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const speech = useSpeech();

  useEffect(() => {
    api('/checks/scope').then(setScope).catch((e) => setError(e.message));
    api<Question[]>('/checks').then(setQuestions).catch(() => {});
  }, []);

  async function generate() {
    setBusy(true);
    setError('');
    try {
      const made = await api<Question[]>('/checks/generate', 'POST', { document_ids: picked, count, language });
      setQuestions((q) => [...made, ...q]);
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  return (
    <main className="check">
      <section>
        <h1>Knowledge check</h1>
        <p>Questions come only from paragraphs you have actually read.</p>
        {scope && !scope.length && <p className="ahead">Nothing studied yet. <Link to="/">Read a few paragraphs</Link> and come back.</p>}
        {scope?.map((s) => (
          <label key={s.document_id}>
            <input type="checkbox" checked={picked.includes(s.document_id)} onChange={() => setPicked(picked.includes(s.document_id) ? picked.filter((x) => x !== s.document_id) : [...picked, s.document_id])} />
            <span>{s.title}<small>{s.studied} studied paragraph{s.studied === 1 ? '' : 's'}</small></span>
          </label>
        ))}
        {!!scope?.length && (
          <>
            <label className="count">Questions
              <select value={count} onChange={(e) => setCount(Number(e.target.value))}>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select>
            </label>
            <button className="primary" onClick={generate} disabled={busy}>Test me</button>
          </>
        )}
        {busy && <Busy label="Writing questions from your reading…" />}
        <Fail error={error} />
        <Player speech={speech} />
      </section>
      <div className="questions">
        {!questions.length && !busy && <div className="empty"><h2>No questions yet</h2></div>}
        {questions.map((q) => <Card key={q.id} q={q} speech={speech} onUpdate={(u) => setQuestions((all) => all.map((x) => (x.id === u.id ? u : x)))} />)}
      </div>
    </main>
  );
}
