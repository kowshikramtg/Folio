import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Companion from '../components/Companion';
import { Busy, Fail, Icon } from '../components/ui';
import { api } from '../lib/api';
import type { Note, Subject } from '../lib/types';
import { useSpeech } from '../lib/voice';

export default function Notes() {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [subject, setSubject] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const speech = useSpeech();

  useEffect(() => void api<Subject[]>('/subjects').then(setSubjects).catch(() => {}), []);
  useEffect(() => {
    const t = setTimeout(() => api<Note[]>(`/notes?q=${encodeURIComponent(q)}${subject ? `&subject_id=${subject}` : ''}`).then(setNotes).catch((e) => setError(e.message)), 200);
    return () => clearTimeout(t);
  }, [q, subject]);

  return (
    <main className="desk">
      <div>
        <div className="bar">
          <h1>Notes</h1>
          <label className="search"><Icon name="search" /><input placeholder="Search notes" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <button className="primary" onClick={() => navigate('/notes/new')}>New note</button>
        </div>
        <div className="subjects">
          <button className={!subject ? 'on' : ''} onClick={() => setSubject(null)}>All subjects</button>
          {subjects.map((s) => <button key={s.id} className={subject === s.id ? 'on' : ''} onClick={() => setSubject(s.id)}>{s.name}</button>)}
        </div>
        <Fail error={error} />
        {!notes ? <Busy label="Opening your notebook…" /> : !notes.length ? (
          <div className="empty"><h2>{q || subject ? 'Nothing matches' : 'No notes yet'}</h2><p>Write one, record one, or save a passage while reading.</p></div>
        ) : (
          <ul className="shelf slips">
            {notes.map((n) => (
              <li key={n.id}>
                <Link to={`/notes/${n.id}`} className="thumb slip">
                  {n.refs[0]?.quote && <q>{n.refs[0].quote.slice(0, 120)}</q>}
                  <p>{n.body.slice(0, 220)}</p>
                </Link>
                <h3>{n.title}</h3>
                <p>{n.kind}{n.audio ? ' · recording' : ''}{n.refs.length ? ` · ${n.refs.length} source${n.refs.length > 1 ? 's' : ''}` : ''}</p>
                <p className="tags">{n.subjects.map((s) => <span key={s.id}>{s.name}</span>)}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
      <aside className="sheet side">
        <h2>Ask your notes</h2>
        <Companion speech={speech} placeholder="Ask anything about your notes…"
          intro={<p>Answers draw on your notes and documents, and say which passages you haven’t read.</p>} />
      </aside>
    </main>
  );
}
