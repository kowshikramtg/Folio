import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Companion from '../components/Companion';
import { Busy, Fail, Icon } from '../components/ui';
import { api, blob } from '../lib/api';
import type { Doc, Subject } from '../lib/types';
import { useSpeech } from '../lib/voice';

/** First page rendered as the cover, so the library looks like the papers themselves. */
function Cover({ id }: { id: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let dead = false;
    (async () => {
      const [pdfjs, file] = await Promise.all([import('pdfjs-dist'), blob(`/documents/${id}/file`)]);
      pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
      const page = await pdf.getPage(1);
      const viewport = page.getViewport({ scale: 360 / page.getViewport({ scale: 1 }).width });
      const c = ref.current;
      if (dead || !c) return;
      c.width = viewport.width;
      c.height = viewport.height;
      await page.render({ canvasContext: c.getContext('2d')!, viewport }).promise;
      await pdf.destroy();
    })().catch(() => {});
    return () => { dead = true; };
  }, [id]);
  return <canvas ref={ref} />;
}

export default function Library() {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [subject, setSubject] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const speech = useSpeech();

  const load = useCallback(async () => {
    try {
      const [d, s] = await Promise.all([api<Doc[]>('/documents'), api<Subject[]>('/subjects')]);
      setDocs(d);
      setSubjects(s);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    const pending = (d: Doc) => d.status === 'processing' || (d.status === 'ready' && !d.indexed && !d.status_detail.includes('failed'));
    if (!docs?.some(pending)) return;
    const t = setTimeout(load, 2000);
    return () => clearTimeout(t);
  }, [docs, load]);

  async function act(fn: () => Promise<unknown>) {
    setError('');
    try { await fn(); await load(); } catch (e) { setError((e as Error).message); }
  }

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    if (subject) form.append('subject_ids', String(subject));
    setUploading(true);
    await act(() => api('/documents', 'POST', form));
    setUploading(false);
  }

  function addSubject(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const name = String(new FormData(form).get('name')).trim();
    if (name) void act(() => api('/subjects', 'POST', { name })).then(() => form.reset());
  }

  const shown = (docs ?? []).filter((d) =>
    d.title.toLowerCase().includes(query.toLowerCase()) && (!subject || d.subjects.some((s) => s.id === subject)));
  const recent = [...(docs ?? [])].filter((d) => d.last_read_at).sort((a, b) => b.last_read_at!.localeCompare(a.last_read_at!))[0];

  return (
    <main className="desk">
      <div>
        <div className="bar">
          <h1>Library</h1>
          <label className="search"><Icon name="search" /><input placeholder="Find a document" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          <label className="primary file">
            {uploading ? 'Uploading…' : 'Add document'}
            <input type="file" accept=".pdf,.png,.jpg,.jpeg,.txt,.md" onChange={upload} disabled={uploading} />
          </label>
        </div>

        <div className="subjects">
          <button className={!subject ? 'on' : ''} onClick={() => setSubject(null)}>All subjects</button>
          {subjects.map((s) => (
            <span key={s.id}>
              <button className={subject === s.id ? 'on' : ''} onClick={() => setSubject(s.id)}>{s.name}</button>
              {subject === s.id && <button aria-label={`Delete subject ${s.name}`} onClick={() => confirm(`Delete the subject “${s.name}”? Documents are kept.`) && act(() => api(`/subjects/${s.id}`, 'DELETE')).then(() => setSubject(null))}><Icon name="x" /></button>}
            </span>
          ))}
          <form onSubmit={addSubject}><input name="name" placeholder="+ New subject" maxLength={80} aria-label="New subject" /></form>
        </div>
        <Fail error={error} />

        {recent && !query && !subject && (
          <Link className="resume" to={`/read/${recent.id}`}>
            <span>Continue reading</span>
            <strong>{recent.title}</strong>
            <span>page {recent.last_page} of {recent.page_count} · {recent.percent}% read →</span>
          </Link>
        )}

        {!docs ? <Busy label="Gathering your papers…" /> : !shown.length ? (
          <div className="empty">
            <h2>{docs.length ? 'Nothing matches' : 'Your desk is clear'}</h2>
            <p>{docs.length ? 'Try another title or subject.' : 'Add a paper, chapter or scanned page. Folio keeps track of what you actually read.'}</p>
          </div>
        ) : (
          <ul className="shelf">
            {shown.map((d) => (
              <li key={d.id}>
                <Link to={`/read/${d.id}`} className="thumb" onClick={(e) => d.status !== 'ready' && e.preventDefault()}>
                  <Cover id={d.id} />
                  <i style={{ width: `${d.percent}%` }} />
                </Link>
                <h3>{d.title}</h3>
                <p>
                  {d.status === 'processing' ? (d.status_detail || 'Processing…')
                    : d.status === 'failed' ? d.status_detail
                    : `${d.page_count} page${d.page_count === 1 ? '' : 's'} · ${d.percent}% read${d.ocr_pages.length ? ' · OCR' : ''}`}
                </p>
                {d.status === 'ready' && !d.indexed && <p className="warn">{d.status_detail.includes('failed') ? <button className="link" onClick={() => act(() => api(`/documents/${d.id}/reprocess`, 'POST'))}>Search index failed. Retry</button> : 'Indexing for cross-document search…'}</p>}
                <p className="tags">
                  {d.subjects.map((s) => <span key={s.id}>{s.name}</span>)}
                  <button className="link" onClick={() => setEditing(editing === d.id ? null : d.id)}>{editing === d.id ? 'Done' : 'Organise'}</button>
                </p>
                {editing === d.id && (
                  <div className="organise">
                    {subjects.length === 0 && <span>Create a subject first.</span>}
                    {subjects.map((s) => {
                      const has = d.subjects.some((x) => x.id === s.id);
                      return (
                        <label key={s.id}><input type="checkbox" checked={has} onChange={() => act(() => api(`/documents/${d.id}`, 'PATCH', {
                          subject_ids: has ? d.subjects.filter((x) => x.id !== s.id).map((x) => x.id) : [...d.subjects.map((x) => x.id), s.id] }))} /> {s.name}</label>
                      );
                    })}
                    <button className="link danger" onClick={() => confirm(`Delete “${d.title}” with its highlights and reading history? Notes are kept.`) && act(() => api(`/documents/${d.id}`, 'DELETE'))}>Delete document</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <aside className="sheet side">
        <h2>Ask your library</h2>
        <Companion speech={speech} placeholder="Where have I read about…"
          intro={<p>Questions here search every document and note, and tell you which passages you have or haven’t read.</p>} />
      </aside>
    </main>
  );
}
