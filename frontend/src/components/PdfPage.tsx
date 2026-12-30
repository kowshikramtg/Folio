import * as pdfjs from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PointerEvent, useEffect, useRef, useState } from 'react';
import { token } from '../lib/api';
import type { Highlight, Paragraph } from '../lib/types';

pdfjs.GlobalWorkerOptions.workerSrc = worker;

export function usePdf(docId: number, url = `/api/documents/${docId}/file`) {
  const [pdf, setPdf] = useState<pdfjs.PDFDocumentProxy | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setPdf(null);
    const task = pdfjs.getDocument({ url, httpHeaders: { Authorization: `Bearer ${token.get()}` } });
    task.promise.then(setPdf).catch((e) => e?.name !== 'AbortException' && setError('The PDF could not be loaded.'));
    return () => void task.destroy();
  }, [url]);
  return { pdf, error };
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export default function PdfPage({ pdf, number, width, ratio, paragraphs, highlights, flash, spoken, figureMode, onFigure }: {
  pdf: pdfjs.PDFDocumentProxy; number: number; width: number; ratio: number; paragraphs: Paragraph[];
  highlights: Highlight[]; flash: number | null; spoken: string; figureMode: boolean; onFigure: (page: number, image: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [rendered, setRendered] = useState(0);
  const [drag, setDrag] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [aspect, setAspect] = useState(ratio);

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '900px' });
    io.observe(root.current!);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!near || !width) return;
    let cancelled = false;
    let task: pdfjs.RenderTask | null = null;
    (async () => {
      const page = await pdf.getPage(number);
      if (cancelled) return;
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / base.width });
      setAspect(base.height / base.width);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const c = canvas.current!;
      c.width = viewport.width * dpr;
      c.height = viewport.height * dpr;
      task = page.render({ canvasContext: c.getContext('2d')!, viewport, transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0] });
      await task.promise;
      const content = await page.getTextContent();
      if (cancelled) return;
      layer.current!.replaceChildren();
      layer.current!.style.setProperty('--scale-factor', String(viewport.scale));
      await new pdfjs.TextLayer({ textContentSource: content, container: layer.current!, viewport }).render();
      if (!cancelled) setRendered((n) => n + 1);
    })().catch(() => {});
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, number, width, near]);

  // Mark the sentence currently being spoken in the text layer (sentence level, not word timing).
  useEffect(() => {
    const spans = [...(layer.current?.querySelectorAll('span') ?? [])];
    spans.forEach((s) => s.classList.remove('spoken'));
    const needle = norm(spoken);
    if (needle.length < 12) return;
    let hay = '';
    const at = spans.map((s) => { const from = hay.length; hay += norm(s.textContent ?? ''); return [from, hay.length]; });
    let i = hay.indexOf(needle);
    let len = needle.length;
    if (i < 0) { len = 30; i = hay.indexOf(needle.slice(0, len)); }
    if (i >= 0) spans.forEach((s, k) => { if (at[k][1] > i && at[k][0] < i + len) s.classList.add('spoken'); });
  }, [spoken, rendered]);

  const point = (e: PointerEvent) => {
    const r = root.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function finish() {
    if (drag) {
      const w = Math.abs(drag.w), h = Math.abs(drag.h);
      if (w > 30 && h > 30) {
        const c = canvas.current!;
        const k = c.width / c.clientWidth;
        const out = document.createElement('canvas');
        const scale = Math.min(1, 1400 / (w * k));
        out.width = w * k * scale;
        out.height = h * k * scale;
        out.getContext('2d')!.drawImage(c, Math.min(drag.x, drag.x + drag.w) * k, Math.min(drag.y, drag.y + drag.h) * k, w * k, h * k, 0, 0, out.width, out.height);
        onFigure(number, out.toDataURL('image/png'));
      }
      setDrag(null);
    }
  }

  const pct = (v: number) => `${v * 100}%`;
  return (
    <div ref={root} className="page" data-page={number} style={{ width, height: width * aspect }}>
      <canvas ref={canvas} style={{ width: '100%', height: '100%' }} />
      {highlights.flatMap((h) => h.rects.map((r, i) => (
        <mark key={`${h.id}-${i}`} style={{ left: pct(r[0]), top: pct(r[1]), width: pct(r[2]), height: pct(r[3]) }} />
      )))}
      {paragraphs.map((p) => p.bbox && (
        <div key={p.id} data-para={p.id} className={`para ${p.status} ${flash === p.id ? 'flash' : ''}`}
          style={{ left: pct(p.bbox[0]), top: pct(p.bbox[1]), width: pct(p.bbox[2] - p.bbox[0]), height: pct(p.bbox[3] - p.bbox[1]) }} />
      ))}
      <div ref={layer} className="textLayer" />
      {figureMode && (
        <div className="lasso"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag({ ...point(e), w: 0, h: 0 }); }}
          onPointerMove={(e) => drag && setDrag({ ...drag, w: point(e).x - drag.x, h: point(e).y - drag.y })}
          onPointerUp={finish}>
          {drag && <div style={{ left: Math.min(drag.x, drag.x + drag.w), top: Math.min(drag.y, drag.y + drag.h), width: Math.abs(drag.w), height: Math.abs(drag.h) }} />}
        </div>
      )}
      <span className="folio-no">{number}</span>
    </div>
  );
}
