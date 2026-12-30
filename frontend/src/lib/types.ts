export type Status = 'understood' | 'read' | 'unread' | 'saved';
export interface Subject { id: number; name: string }
export interface Doc {
  id: number; title: string; page_count: number; status: string; status_detail: string; indexed: boolean;
  ocr_pages: number[]; last_page: number; last_read_at: string | null; visited_pages: number[]; bookmarks: number[];
  subjects: Subject[]; paragraphs_total: number; paragraphs_read: number; paragraphs_understood: number; percent: number;
}
export interface Paragraph {
  id: number; page: number; number: number; section: string; kind: string; text: string;
  bbox: [number, number, number, number] | null; status: Status;
}
export interface Highlight { id: number; page: number; text: string; rects: number[][]; paragraph_id: number | null }
export interface FullDoc extends Doc { paragraphs: Paragraph[]; highlights: Highlight[] }
export interface Source {
  ref?: string; type: 'passage' | 'note'; status: Status; text: string;
  document_id?: number; document?: string; paragraph_id?: number; paragraph?: number; page?: number;
  note_id?: number; title?: string;
}
export interface NoteRef { document_id: number; document?: string; paragraph_id: number | null; page?: number | null; paragraph?: number | null; quote: string }
export interface Note {
  id: number; title: string; body: string; kind: string; audio: boolean; indexed: boolean; updated_at: string;
  subjects: Subject[]; refs: NoteRef[];
}
