import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import type { Paragraph } from '../lib/types';
import PdfPage, { usePdf } from './PdfPage';
import { Busy, Fail } from './ui';

export interface Target { share_id: number; paragraph_id?: number }

function Pages({ url, paragraphs, target, onPick }: { url: string; paragraphs: Paragraph[]; target: number | null; onPick: (p: Paragraph) => void }) {
  const { pdf, error } = usePdf(0, url);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(target);
  useEffect(() => setWidth(Math.min(box.current!.clientWidth - 24, 760)), []);
  useEffect(() => {
    const p = paragraphs.find((x) => x.id === target);
    if (!p || !pdf || !width) return;
    setPicked(p.id);
    const t = setTimeout(() => {
      const sheet = box.current?.querySelector<HTMLElement>(`[data-page="${p.page}"]`);
      if (sheet) box.current!.scrollTop = sheet.offsetTop + (p.bbox?.[1] ?? 0) * sheet.offsetHeight - 120;
    }, 300);
    return () => clearTimeout(t);
  }, [target, !!pdf, width]);
  const byPage = useMemo(() => {
    const m = new Map<number, Paragraph[]>();
    paragraphs.forEach((p) => m.set(p.page, [...(m.get(p.page) ?? []), p]));
    return m;
  }, [paragraphs]);
  return (
    <div className="pages" ref={box} onClick={(e) => {
      const page = (e.target as HTMLElement).closest<HTMLElement>('[data-page]');
      if (!page) return;
      const r = page.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      const p = byPage.get(Number(page.dataset.page))?.find((q) => q.bbox && x >= q.bbox[0] && x <= q.bbox[2] && y >= q.bbox[1] && y <= q.bbox[3]);
      if (p) { setPicked(p.id); onPick(p); }
    }}>
      {!pdf && !error && <Busy label="Opening shared document…" />}
      <Fail error={error} />
      {pdf && width > 0 && Array.from({ length: pdf.numPages }, (_, i) => i + 1).map((n) => (
        <PdfPage key={n} pdf={pdf} number={n} width={width} ratio={1.3} paragraphs={byPage.get(n) ?? []} highlights={[]}
          flash={picked} spoken="" figureMode={false} onFigure={() => {}} />
      ))}
    </div>
  );
}

/** Read-only view of a shared resource. Picking a paragraph attaches it to your next message. */
export default function Preview({ roomId, target, me, onClose, onDiscuss }: {
  roomId: number; target: Target; me: number; onClose: () => void;
  onDiscuss: (p: { share_id: number; paragraph_id: number; label: string }) => void;
}) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<Paragraph | null>(null);
  useEffect(() => { setData(null); setPicked(null); api(`/rooms/${roomId}/shares/${target.share_id}`).then(setData).catch((e) => setError(e.message)); }, [target.share_id]);
  return (
    <div className="modal" onClick={onClose}>
      <div className="sheet preview" role="dialog" aria-label={data?.title ?? 'Shared resource'} onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>{data?.title}<small>{data && ` shared by ${data.owner}`}</small></h2>
          {data?.kind === 'document' && data.owner_id === me && <Link to={`/read/${data.document_id}`}>Open in Reading Studio</Link>}
          <button className="link" onClick={onClose}>Close</button>
        </header>
        <Fail error={error} />
        {!data && !error && <Busy label="Opening…" />}
        {data?.kind === 'note' && (
          <div className="pages"><div className="prose">{data.quotes.map((q: string, i: number) => <blockquote key={i}>{q}</blockquote>)}
            {data.body.split('\n').map((l: string, i: number) => <p key={i}>{l}</p>)}</div></div>
        )}
        {data?.kind === 'document' && <Pages url={`/api/rooms/${roomId}/shares/${target.share_id}/file`} paragraphs={data.paragraphs} target={target.paragraph_id ?? null} onPick={setPicked} />}
        {data?.kind === 'document' && (
          <footer>
            {picked ? <><span>p.{picked.page} ¶{picked.number} · {picked.text.slice(0, 90)}…</span>
              <button className="primary" onClick={() => onDiscuss({ share_id: target.share_id, paragraph_id: picked.id, label: `${data.title} · p.${picked.page} ¶${picked.number}` })}>Discuss this paragraph</button></>
              : <span className="muted">Click a paragraph to discuss it with the room.</span>}
          </footer>
        )}
      </div>
    </div>
  );
}
