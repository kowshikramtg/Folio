import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Companion, { Request } from '../components/Companion';
import PdfPage, { usePdf } from '../components/PdfPage';
import SaveNote, { Draft } from '../components/SaveNote';
import { Busy, Fail, Icon, readableCitations, statusLabel } from '../components/ui';
import Visual from '../components/Visual';
import { api } from '../lib/api';
import type { FullDoc, Highlight, Note, Paragraph } from '../lib/types';
import { useSpeech } from '../lib/voice';
import { useLanguage } from '../main';

interface Selection { text: string; page: number; rects: number[][]; paragraph: Paragraph | null; x: number; y: number }

export default function Studio() {
  const id = Number(useParams().id);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [language] = useLanguage();
  const [doc, setDoc] = useState<FullDoc | null>(null);
  const [error, setError] = useState('');
  const { pdf, error: pdfError } = usePdf(id);
  const scroller = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [ratio, setRatio] = useState(1.3);
  const [page, setPage] = useState(1);
  const [flash, setFlash] = useState<number | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [figureMode, setFigureMode] = useState(false);
  const [query, setQuery] = useState('');
  const [hit, setHit] = useState(0);
  const [tab, setTab] = useState<'ask' | 'notes' | 'map' | 'marks'>('ask');
  const [panel, setPanel] = useState(window.innerWidth > 900);
  const [request, setRequest] = useState<Request | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [visual, setVisual] = useState<{ type: string; spec: any } | null>(null);
  const [busyVisual, setBusyVisual] = useState('');
  const [large, setLarge] = useState(false);
  const speech = useSpeech();
  const restored = useRef(false);
  const lastActive = useRef(Date.now());

  const load = useCallback(() => api<FullDoc>(`/documents/${id}`).then(setDoc).catch((e) => setError(e.message)), [id]);
  useEffect(() => { restored.current = false; setDoc(null); void load(); }, [load]);
  useEffect(() => { if (tab === 'notes' && !draft) api<Note[]>(`/notes?document_id=${id}`).then(setNotes).catch(() => {}); }, [tab, draft, id]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFit(Math.min(el.clientWidth - 48, 900)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!doc]);
  useEffect(() => void pdf?.getPage(1).then((p) => { const v = p.getViewport({ scale: 1 }); setRatio(v.height / v.width); }), [pdf]);
  const width = Math.round(Math.max(280, fit) * zoom);

  const byPage = useMemo(() => {
    const map = new Map<number, Paragraph[]>();
    doc?.paragraphs.forEach((p) => map.set(p.page, [...(map.get(p.page) ?? []), p]));
    return map;
  }, [doc]);

  const goPage = useCallback((n: number) => {
    const el = scroller.current;
    const sheet = el?.querySelector<HTMLElement>(`[data-page="${n}"]`);
    if (el && sheet) el.scrollTop = sheet.offsetTop - 12;
  }, []);
  const goPara = useCallback((pid: number) => {
    const p = doc?.paragraphs.find((x) => x.id === pid);
    if (!p) return;
    const sheet = scroller.current?.querySelector<HTMLElement>(`[data-page="${p.page}"]`);
    if (sheet && scroller.current)
      scroller.current.scrollTo({ top: sheet.offsetTop + (p.bbox?.[1] ?? 0) * sheet.offsetHeight - scroller.current.clientHeight / 3 });
    setFlash(pid);
    setTimeout(() => setFlash((f) => (f === pid ? null : f)), 3500);
  }, [doc]);

  // Resume where the reader left off, or jump to a cited passage.
  const target = Number(params.get('p')) || null;
  useEffect(() => {
    if (!doc || !pdf || !fit || doc.id !== id) return;
    const t = setTimeout(() => {
      if (target) { goPara(target); setParams({}, { replace: true }); }
      else if (!restored.current) goPage(doc.last_page);
      restored.current = true;
    }, restored.current ? 0 : 250);
    return () => clearTimeout(t);
  }, [doc?.id, !!pdf, !!fit, target]);

  // Reading intelligence: credit a paragraph only while it sits in the central reading band of a focused tab.
  const pending = useRef(new Map<number, number>());
  const pageRef = useRef(1);
  pageRef.current = page;
  useEffect(() => {
    const active = () => (lastActive.current = Date.now());
    const events = ['pointermove', 'keydown', 'wheel', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, active, { passive: true }));
    let last = '';
    let ticks = 0;
    const flush = () => {
      if (!restored.current) return;
      const seen = [...pending.current].map(([paragraph_id, seconds]) => ({ paragraph_id, seconds }));
      const key = `${pageRef.current}`;
      if (!seen.length && key === last) return;
      pending.current.clear();
      last = key;
      api(`/documents/${id}/progress`, 'POST', { page: pageRef.current, seen }).then((r) => {
        if (r.newly_read.length)
          setDoc((d) => d && ({ ...d, percent: r.percent, paragraphs: d.paragraphs.map((p) => r.newly_read.includes(p.id) && p.status === 'unread' ? { ...p, status: 'read' } : p) }));
      }).catch(() => {});
    };
    const timer = setInterval(() => {
      const el = scroller.current;
      if (!el || !restored.current || document.visibilityState !== 'visible' || Date.now() - lastActive.current > 90000) return;
      const view = el.getBoundingClientRect();
      const top = view.top + view.height * 0.08, bottom = view.bottom - view.height * 0.12;
      el.querySelectorAll<HTMLElement>('[data-para]').forEach((node) => {
        const r = node.getBoundingClientRect();
        const overlap = Math.min(r.bottom, bottom) - Math.max(r.top, top);
        if (overlap > 0 && (overlap >= r.height * 0.7 || overlap >= (bottom - top) * 0.6)) {
          const pid = Number(node.dataset.para);
          pending.current.set(pid, (pending.current.get(pid) ?? 0) + 1);
        }
      });
      if (++ticks % 4 === 0) flush();
    }, 1000);
    return () => { clearInterval(timer); flush(); events.forEach((e) => window.removeEventListener(e, active)); };
  }, [id]);

  function onScroll() {
    const el = scroller.current!;
    const mid = el.scrollTop + el.clientHeight / 3;
    let current = 1;
    el.querySelectorAll<HTMLElement>('[data-page]').forEach((n) => { if (n.offsetTop <= mid) current = Number(n.dataset.page); });
    if (current !== page) setPage(current);
    setSelection(null);
  }

  function capture() {
    setTimeout(() => {
      const s = window.getSelection();
      const text = s?.toString().replace(/\s+/g, ' ').trim() ?? '';
      const host = (s?.anchorNode?.parentElement)?.closest<HTMLElement>('[data-page]');
      if (!s || s.isCollapsed || text.length < 2 || !host) return setSelection(null);
      const box = host.getBoundingClientRect();
      const client = [...s.getRangeAt(0).getClientRects()].filter((r) => r.width > 1 && r.height > 1 && r.width < box.width * 0.99);
      if (!client.length) return;
      const rects = client.slice(0, 100).map((r) => [(r.left - box.left) / box.width, (r.top - box.top) / box.height, r.width / box.width, r.height / box.height]);
      const n = Number(host.dataset.page);
      const [cx, cy] = [rects[0][0] + rects[0][2] / 2, rects[0][1] + rects[0][3] / 2];
      const paragraph = byPage.get(n)?.find((p) => p.bbox && cx >= p.bbox[0] - 0.01 && cx <= p.bbox[2] + 0.01 && cy >= p.bbox[1] - 0.005 && cy <= p.bbox[3] + 0.005) ?? null;
      setSelection({ text: text.slice(0, 4000), page: n, rects, paragraph, x: Math.min(Math.max(client[0].left, 8), window.innerWidth - 380), y: Math.max(client[0].top - 46, 56) });
    }, 0);
  }

  const done = () => { window.getSelection()?.removeAllRanges(); setSelection(null); };
  function ask(question: string, extra: Partial<Request> = {}) {
    setTab('ask');
    setPanel(true);
    setRequest({ key: Date.now(), question, page, selection: selection?.text, paragraphId: selection?.paragraph?.id, ...extra });
    done();
  }
  async function highlight() {
    const s = selection!;
    done();
    try {
      const h = await api<Highlight>(`/documents/${id}/highlights`, 'POST', { page: s.page, text: s.text, rects: s.rects, paragraph_id: s.paragraph?.id ?? null });
      setDoc((d) => d && ({ ...d, highlights: [...d.highlights, h] }));
    } catch (e) { setError((e as Error).message); }
  }
  async function understood(p: Paragraph) {
    done();
    try {
      const r = await api(`/paragraphs/${p.id}/understood?value=${p.status !== 'understood'}`, 'POST');
      setDoc((d) => d && ({ ...d, paragraphs: d.paragraphs.map((x) => (x.id === p.id ? { ...x, status: r.status } : x)) }));
    } catch (e) { setError((e as Error).message); }
  }
  async function visualize(type: string) {
    setTab('map');
    setPanel(true);
    setVisual(null);
    setError('');
    setBusyVisual('Sarvam 105B is structuring the passage…');
    const text = selection?.text && selection.text.split(' ').length > 15 ? selection.text : '';
    done();
    try { setVisual(await api('/visuals', 'POST', { document_id: id, type, selection: text, page, language })); }
    catch (e) { setError((e as Error).message); }
    setBusyVisual('');
  }
  async function bookmark() {
    const marks = doc!.bookmarks.includes(page) ? doc!.bookmarks.filter((b) => b !== page) : [...doc!.bookmarks, page];
    const d = await api(`/documents/${id}`, 'PATCH', { bookmarks: marks }).catch((e) => setError(e.message));
    if (d) setDoc((old) => old && ({ ...old, bookmarks: d.bookmarks }));
  }

  const hits = useMemo(() => query.trim().length < 2 ? [] : doc?.paragraphs.filter((p) => p.text.toLowerCase().includes(query.trim().toLowerCase())) ?? [], [doc, query]);
  const find = (i: number) => { if (hits.length) { const k = (i + hits.length) % hits.length; setHit(k); goPara(hits[k].id); } };

  if (!doc) return <main className="studio-load">{error ? <><Fail error={error} /><Link to="/">Back to library</Link></> : <Busy label="Laying out your document…" />}</main>;
  const spoken = speech.id && !speech.loading ? speech.list[speech.index] ?? '' : '';
  const current = byPage.get(page) ?? [];

  return (
    <main className={`studio ${panel ? 'with-panel' : ''}`}>
      <section className="sheet reader">
        <div className="tools">
          <button className="icon" onClick={() => navigate('/')} aria-label="Back to library"><Icon name="back" /></button>
          <h1 title={doc.title}>{doc.title}<small>{current.find((p) => p.section)?.section}</small></h1>
          <span className="pager">
            <input aria-label="Page number" key={page} defaultValue={page} inputMode="numeric"
              onKeyDown={(e) => { if (e.key === 'Enter') goPage(Math.min(doc.page_count, Math.max(1, Number(e.currentTarget.value) || 1))); }} />
            / {doc.page_count}
          </span>
          <button className="icon" onClick={() => setZoom((z) => Math.max(0.6, z - 0.15))} aria-label="Zoom out"><Icon name="minus" /></button>
          <button className="icon" onClick={() => setZoom((z) => Math.min(2.4, z + 0.15))} aria-label="Zoom in"><Icon name="plus" /></button>
          <label className="search">
            <Icon name="search" />
            <input placeholder="Search text" value={query} onChange={(e) => { setQuery(e.target.value); setHit(-1); }} onKeyDown={(e) => e.key === 'Enter' && find(hit + (e.shiftKey ? -1 : 1))} />
            {query.trim().length > 1 && <span>{hits.length ? `${Math.max(hit, 0) + 1}/${hits.length}` : 'none'}</span>}
          </label>
          <button className={`icon ${doc.bookmarks.includes(page) ? 'on' : ''}`} onClick={bookmark} title="Bookmark this page" aria-label="Bookmark this page"><Icon name="mark" filled={doc.bookmarks.includes(page)} /></button>
          <button className={`icon ${figureMode ? 'on' : ''}`} onClick={() => setFigureMode(!figureMode)} title="Select a figure or table" aria-label="Select a figure or table"><Icon name="frame" /></button>
          <button className={`icon ${panel ? 'on' : ''}`} onClick={() => setPanel(!panel)} title="Companion" aria-label="Toggle companion"><Icon name="panel" /></button>
        </div>
        <div className="progress" title={`${doc.percent}% read`}><i style={{ width: `${doc.percent}%` }} /></div>
        {figureMode && <p className="hint">Drag a box around a figure, diagram or table.</p>}
        <Fail error={pdfError} />
        <div className="pages" ref={scroller} onScroll={onScroll} onPointerUp={capture}>
          {!pdf && !pdfError && <Busy label="Rendering pages…" />}
          {pdf && fit > 0 && Array.from({ length: pdf.numPages }, (_, i) => i + 1).map((n) => (
            <PdfPage key={n} pdf={pdf} number={n} width={width} ratio={ratio} flash={flash} spoken={spoken} figureMode={figureMode}
              paragraphs={byPage.get(n) ?? []} highlights={doc.highlights.filter((h) => h.page === n)}
              onFigure={(p, image) => { setFigureMode(false); ask('Explain this figure.', { image, page: p, selection: undefined }); }} />
          ))}
        </div>
      </section>

      {selection && (
        <div className="selbar" style={{ left: selection.x, top: selection.y }} onPointerDown={(e) => e.preventDefault()}>
          <button onClick={() => ask('Explain this.')}>Explain</button>
          <button onClick={() => ask('Explain this simply, with a real-world example.')}>Simply</button>
          <button onClick={() => ask('Explain this passage.', { aloud: true })}>Aloud</button>
          <button onClick={() => { speech.play('passage', [{ text: selection.text, language: 'en-IN' }]); setPanel(true); setTab('ask'); done(); }}>Listen</button>
          <button onClick={highlight}>Highlight</button>
          <button onClick={() => { setDraft({ title: selection.text.slice(0, 60), body: '', kind: 'passage', ref: { document_id: id, paragraph_id: selection.paragraph?.id ?? null, quote: selection.text } }); done(); }}>Note</button>
          {selection.paragraph && <button onClick={() => understood(selection.paragraph!)}>{selection.paragraph.status === 'understood' ? 'Not understood' : 'Understood'}</button>}
        </div>
      )}

      <aside className="sheet side" hidden={!panel}>
        <div className="tabs" role="tablist">
          {([['ask', 'Companion'], ['notes', 'Notes'], ['map', 'Visualise'], ['marks', 'Trail']] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>
          ))}
          <button className="icon close" onClick={() => setPanel(false)} aria-label="Close panel"><Icon name="x" /></button>
        </div>
        <div className="tab" hidden={tab !== 'ask'}>
          <Companion documentId={id} page={page} speech={speech} request={request} placeholder="Ask about this document…"
            intro={<><p>Select any sentence to have it explained, read aloud or saved.</p>
              <div className="starters">{['Summarise what I have read so far.', 'What is this page about?', 'Where have I encountered this idea before?'].map((q) => <button key={q} onClick={() => ask(q, { selection: undefined })}>{q}</button>)}</div></>}
            onSave={(t) => setDraft({ title: t.question.slice(0, 80), body: readableCitations(t.answer, t.sources), kind: 'explanation',
              ref: { document_id: id, paragraph_id: t.paragraphId ?? t.sources.find((s) => s.document_id === id)?.paragraph_id ?? null, quote: t.selection ?? '' } })} />
        </div>
        {tab === 'notes' && (
          <div className="tab scroll">
            {!notes.length && <p className="intro">No notes linked to this document yet. Select a passage and choose “Note”.</p>}
            {notes.map((n) => <Link key={n.id} className="note-line" to={`/notes/${n.id}`}><strong>{n.title}</strong><span>{n.body.slice(0, 140) || n.refs[0]?.quote.slice(0, 140)}</span></Link>)}
          </div>
        )}
        {tab === 'map' && (
          <div className="tab scroll">
            <p className="intro">Draw page {page} (or your selection) as:</p>
            <div className="starters row">{[['concept_map', 'Concept map'], ['flowchart', 'Flowchart'], ['tree', 'Knowledge tree'], ['comparison', 'Comparison'], ['chart', 'Chart']].map(([k, l]) => <button key={k} disabled={!!busyVisual} onClick={() => visualize(k)}>{l}</button>)}</div>
            {busyVisual && <Busy label={busyVisual} />}
            <Fail error={error} />
            {visual && <button className="link" onClick={() => setLarge(true)}>Open large</button>}
            {visual && !large && <Visual type={visual.type} spec={visual.spec} />}
          </div>
        )}
        {tab === 'marks' && (
          <div className="tab scroll">
            <p className="intro">{doc.percent}% of paragraphs read · {doc.paragraphs.filter((p) => p.status === 'understood').length} marked understood. A paragraph counts only after it has stayed on screen long enough.</p>
            <h4>Bookmarks</h4>
            {!doc.bookmarks.length && <p className="muted">None yet.</p>}
            {doc.bookmarks.map((b) => <button key={b} className="note-line" onClick={() => goPage(b)}><strong>Page {b}</strong></button>)}
            <h4>Highlights</h4>
            {!doc.highlights.length && <p className="muted">None yet.</p>}
            {doc.highlights.map((h) => (
              <div key={h.id} className="note-line">
                <button className="link" onClick={() => h.paragraph_id ? goPara(h.paragraph_id) : goPage(h.page)}>p.{h.page} — {h.text.slice(0, 120)}</button>
                <button className="icon" aria-label="Remove highlight" onClick={() => api(`/highlights/${h.id}`, 'DELETE').then(() => setDoc((d) => d && ({ ...d, highlights: d.highlights.filter((x) => x.id !== h.id) })))}><Icon name="x" /></button>
              </div>
            ))}
            <h4>This page</h4>
            {current.filter((p) => p.kind !== 'heading').map((p) => (
              <div key={p.id} className="note-line">
                <button className="link" onClick={() => goPara(p.id)}>¶{p.number} {p.text.slice(0, 80)}…</button>
                <button className={`badge ${p.status}`} onClick={() => understood(p)} title="Toggle understood">{statusLabel[p.status]}</button>
              </div>
            ))}
            {!doc.paragraphs.some((p) => p.status !== 'unread') && (
              <button className="link" onClick={() => api(`/documents/${id}/reprocess?page=${page}`, 'POST').then(() => { setError(''); navigate('/'); }).catch((e) => setError(e.message))}>Re-read page {page} with Sarvam Vision (OCR)</button>
            )}
            <Fail error={error} />
          </div>
        )}
      </aside>
      {large && visual && (
        <div className="modal" onClick={() => setLarge(false)}>
          <div className="sheet wide" role="dialog" aria-label={visual.spec.title} onClick={(e) => e.stopPropagation()}>
            <button className="link" onClick={() => setLarge(false)}>Close</button>
            <Visual type={visual.type} spec={visual.spec} />
          </div>
        </div>
      )}
      {draft && <SaveNote draft={draft} onClose={() => setDraft(null)} />}
    </main>
  );
}
