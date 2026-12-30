import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { Note, NoteRef } from '../lib/types';
import { Busy, Fail } from './ui';

export interface Draft { title: string; body: string; kind: string; ref: NoteRef }

/** Choose where a passage or explanation goes: a new note, or appended to an existing one. */
export default function SaveNote({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [title, setTitle] = useState(draft.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => void api<Note[]>('/notes').then(setNotes).catch((e) => setError(e.message)), []);

  async function save(into?: Note) {
    setBusy(true);
    setError('');
    const strip = (r: NoteRef) => ({ document_id: r.document_id, paragraph_id: r.paragraph_id, quote: r.quote });
    try {
      if (into)
        await api(`/notes/${into.id}`, 'PUT', {
          title: into.title, kind: into.kind, body: `${into.body}\n\n${draft.body}`.trim(),
          subject_ids: into.subjects.map((s) => s.id), refs: [...into.refs, draft.ref].map(strip) });
      else await api('/notes', 'POST', { title: title.trim() || 'Untitled note', body: draft.body, kind: draft.kind, refs: [strip(draft.ref)] });
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="modal" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label="Save to notes" onClick={(e) => e.stopPropagation()}>
        <h2>Save to notes</h2>
        <label>New note title<input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></label>
        <button className="primary" disabled={busy} onClick={() => save()}>Create note</button>
        {notes.length > 0 && <p>or add to an existing note</p>}
        <div className="pick">{notes.map((n) => <button key={n.id} disabled={busy} onClick={() => save(n)}>{n.title}</button>)}</div>
        {busy && <Busy label="Saving and indexing…" />}
        <Fail error={error} />
        <button className="link" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
