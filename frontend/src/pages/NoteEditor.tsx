import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Companion from '../components/Companion';
import { Busy, Fail, Icon, readableCitations } from '../components/ui';
import { api, blob } from '../lib/api';
import type { Doc, Note, NoteRef, Subject } from '../lib/types';
import { LANGUAGES, transcribe, useRecorder, useSpeech } from '../lib/voice';
import { useLanguage } from '../main';

export default function NoteEditor() {
  const { id } = useParams();
  const isNew = id === 'new';
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [kind, setKind] = useState('manual');
  const [refs, setRefs] = useState<NoteRef[]>([]);
  const [chosen, setChosen] = useState<number[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [audio, setAudio] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState('');
  const [busy, setBusy] = useState(isNew ? '' : 'Opening note…');
  const [error, setError] = useState('');
  const [state, setState] = useState('');
  const speech = useSpeech();
  const [language] = useLanguage();

  async function translate() {
    setBusy('Sarvam Translate is preparing a formal translation…');
    setError('');
    try {
      const r = await api('/ai/translate', 'POST', { text: body.slice(0, 6000), target: language, formal: true });
      setBody((b) => `${b}\n\n${r.text}`);
      setState('Unsaved changes');
    } catch (e) { setError((e as Error).message); }
    setBusy('');
  }

  useEffect(() => {
    api<Subject[]>('/subjects').then(setSubjects).catch(() => {});
    api<Doc[]>('/documents').then(setDocs).catch(() => {});
    if (isNew) return;
    api<Note[]>('/notes').then(async (all) => {
      const n = all.find((x) => x.id === Number(id));
      if (!n) throw new Error('Note not found');
      setTitle(n.title); setBody(n.body); setKind(n.kind); setRefs(n.refs); setChosen(n.subjects.map((s) => s.id));
      if (n.audio) setAudioUrl(URL.createObjectURL(await blob(`/notes/${n.id}/audio`)));
      setBusy('');
    }).catch((e) => { setError(e.message); setBusy(''); });
  }, [id]);

  const mic = useRecorder(async (recording) => {
    setBusy('Transcribing with Saaras…');
    setError('');
    try {
      const form = new FormData();
      form.append('file', recording, 'note');
      const saved = await api('/notes/audio', 'POST', form); // keep the original even if transcription fails
      setAudio(saved.audio);
      setAudioUrl(URL.createObjectURL(recording));
      setKind('voice');
      const { transcript } = await transcribe(recording);
      setBody((b) => `${b}\n${transcript}`.trim());
      setTitle((t) => t || transcript.slice(0, 60));
    } catch (e) { setError((e as Error).message); }
    setBusy('');
  });

  async function save() {
    setBusy('Saving and indexing…');
    setError('');
    try {
      const n = await api<Note>(isNew ? '/notes' : `/notes/${id}`, isNew ? 'POST' : 'PUT', {
        title: title.trim() || 'Untitled note', body, kind, audio, subject_ids: chosen,
        refs: refs.map((r) => ({ document_id: r.document_id, paragraph_id: r.paragraph_id, quote: r.quote })) });
      setState(n.indexed ? 'Saved' : 'Saved, but not searchable by meaning (embedding failed)');
      if (isNew) navigate(`/notes/${n.id}`, { replace: true });
    } catch (e) { setError((e as Error).message); }
    setBusy('');
  }

  return (
    <main className="studio with-panel editor">
      <section className="sheet reader">
        <div className="tools">
          <button className="icon" onClick={() => navigate('/notes')} aria-label="Back to notes"><Icon name="back" /></button>
          <h1>{isNew ? 'New note' : 'Note'}<small>{state}</small></h1>
          <button onClick={() => (mic.recording ? mic.stop() : mic.start())} disabled={!!busy} className={mic.recording ? 'recording' : ''}>
            <Icon name={mic.recording ? 'stop' : 'mic'} /> {mic.recording ? 'Stop recording' : 'Voice note'}
          </button>
          <button onClick={() => speech.play('note', [{ text: body, language: /[\u0C80-\u0CFF]/.test(body) ? 'kn-IN' : /[\u0900-\u097F]/.test(body) ? 'hi-IN' : 'en-IN' }])} disabled={!body.trim()}>Listen</button>
          {language !== 'en-IN' && <button onClick={translate} disabled={!body.trim() || !!busy} title="Append a formal translation">Translate to {LANGUAGES.find(([c]) => c === language)?.[1]}</button>}
          {!isNew && <button className="danger" onClick={() => confirm('Delete this note?') && api(`/notes/${id}`, 'DELETE').then(() => navigate('/notes')).catch((e) => setError(e.message))}>Delete</button>}
          <button className="primary" onClick={save} disabled={!!busy || mic.recording}>Save</button>
        </div>
        <div className="pages writing">
          <div className="manuscript">
            <input className="title" value={title} maxLength={200} placeholder="Title" onChange={(e) => { setTitle(e.target.value); setState(''); }} />
            {busy && <Busy label={busy} />}
            <Fail error={error || mic.error} />
            {refs.map((r, i) => (
              <figure key={i} className="passage">
                {r.quote && <blockquote>{r.quote}</blockquote>}
                <figcaption>
                  <Link to={`/read/${r.document_id}${r.paragraph_id ? `?p=${r.paragraph_id}` : ''}`}>{r.document || docs.find((d) => d.id === r.document_id)?.title}{r.page ? ` · p.${r.page} ¶${r.paragraph}` : ''} →</Link>
                  <button className="icon" onClick={() => setRefs(refs.filter((_, k) => k !== i))} aria-label="Remove source"><Icon name="x" /></button>
                </figcaption>
              </figure>
            ))}
            {audioUrl && <audio controls src={audioUrl} />}
            <textarea value={body} placeholder="Your explanation, in your own words…" onChange={(e) => { setBody(e.target.value); setState(''); }} />
            <div className="links">
              <h4>Subjects</h4>
              {!subjects.length && <span className="muted">Create subjects in the library.</span>}
              {subjects.map((s) => (
                <label key={s.id}><input type="checkbox" checked={chosen.includes(s.id)} onChange={() => setChosen(chosen.includes(s.id) ? chosen.filter((x) => x !== s.id) : [...chosen, s.id])} /> {s.name}</label>
              ))}
              <h4>Documents</h4>
              <select value="" onChange={(e) => { const d = Number(e.target.value); if (d) setRefs([...refs, { document_id: d, paragraph_id: null, quote: '' }]); }}>
                <option value="">Link a document…</option>
                {docs.filter((d) => !refs.some((r) => r.document_id === d.id)).map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
              </select>
            </div>
          </div>
        </div>
      </section>
      <aside className="sheet side">
        <h2>About this note</h2>
        <Companion speech={speech} placeholder="Ask anything about this…"
          intro={<><p>Ask Folio to check your understanding against your sources.</p></>}
          onSave={(t) => { setBody((b) => `${b}\n\n${readableCitations(t.answer, t.sources)}`.trim()); setState('Unsaved changes'); }}
          request={null} />
        {body.trim() && <p className="muted">Tip: ask “Is my understanding correct?” and paste the sentence you want checked.</p>}
      </aside>
    </main>
  );
}
