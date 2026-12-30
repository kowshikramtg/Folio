import { Fragment, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Source } from '../lib/types';
import type { Speech } from '../lib/voice';

const PATHS: Record<string, string> = {
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  wave: 'M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4',
  send: 'M5 12h14M13 6l6 6-6 6', stop: 'M7 7h10v10H7z', play: 'M8 5l11 7-11 7z', pause: 'M9 5v14M15 5v14',
  back: 'M19 12H5M11 6l-6 6 6 6', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', mark: 'M6 3h12v18l-6-4-6 4z',
  frame: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', x: 'M6 6l12 12M18 6L6 18', panel: 'M4 4h16v16H4zM15 4v16',
};

export const Icon = ({ name, filled }: { name: string; filled?: boolean }) => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={PATHS[name]} />
  </svg>
);

export const Busy = ({ label }: { label: string }) => (
  <div className="busy" role="status"><i /><span>{label}</span></div>
);
export const Fail = ({ error }: { error: string }) => (error ? <div className="fail" role="alert">{error}</div> : null);

function inline(text: string, onCite?: (ref: string) => void): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[S\d+(?:\s*,\s*S\d+)*\])/g).map((t, i) => {
    if (t.startsWith('**')) return <strong key={i}>{inline(t.slice(2, -2), onCite)}</strong>;
    if (t.startsWith('`')) return <code key={i}>{t.slice(1, -1)}</code>;
    if (/^\[S\d/.test(t))
      return <Fragment key={i}>{t.match(/S\d+/g)!.map((r) => (
        <button key={r} className="cite" onClick={() => onCite?.(r)} title="Open source">{r.slice(1)}</button>
      ))}</Fragment>;
    return t;
  });
}

/** Small safe markdown subset rendered as React elements (never innerHTML). */
export function Prose({ text, onCite }: { text: string; onCite?: (ref: string) => void }) {
  return (
    <div className="prose">
      {text.split('\n').map((line, i) => {
        const t = line.trim();
        if (!t) return null;
        const h = t.match(/^#{1,4}\s+(.*)/);
        if (h) return <h4 key={i}>{inline(h[1], onCite)}</h4>;
        const li = t.match(/^(?:[-*•]|\d+\.)\s+(.*)/);
        if (li) return <p key={i} className="li" data-n={/^\d/.test(t) ? t.split('.')[0] + '.' : '—'}>{inline(li[1], onCite)}</p>;
        return <p key={i}>{inline(t, onCite)}</p>;
      })}
    </div>
  );
}

export const statusLabel = { understood: 'understood', read: 'read', unread: 'not read yet', saved: 'your note' };

export const sourceLink = (s: Source) =>
  s.type === 'note' ? `/notes/${s.note_id}` : `/read/${s.document_id}?p=${s.paragraph_id}`;

export const readableCitations = (text: string, sources: Source[]) =>
  text.replace(/\s*\[(S\d+(?:\s*,\s*S\d+)*)\]/g, (_, group: string) => {
    const names = group.match(/S\d+/g)!.map((r) => sources.find((s) => s.ref === r))
      .filter((s): s is Source => !!s).map((s) => (s.type === 'note' ? `note “${s.title}”` : `${s.document}, p.${s.page} ¶${s.paragraph}`));
    return names.length ? ` (${names.join('; ')})` : '';
  });

export const Citation = ({ s }: { s: Source }) => (
  <Link className={`source ${s.status}`} to={sourceLink(s)}>
    <b>{s.ref?.slice(1) ?? '→'}</b>
    <span>{s.type === 'note' ? s.title : `${s.document} · p.${s.page} ¶${s.paragraph}`}</span>
    <em>{statusLabel[s.status]}</em>
  </Link>
);

export function Player({ speech }: { speech: Speech }) {
  if (!speech.id) return <Fail error={speech.error} />;
  return (
    <div className="player">
      <button className="icon" onClick={speech.toggle} disabled={speech.loading} aria-label={speech.paused ? 'Resume' : 'Pause'}>
        <Icon name={speech.paused ? 'play' : 'pause'} />
      </button>
      <p>{speech.loading ? 'Preparing voice…' : speech.list[speech.index]}</p>
      <button className="icon" onClick={speech.stop} aria-label="Stop speaking"><Icon name="stop" /></button>
    </div>
  );
}
