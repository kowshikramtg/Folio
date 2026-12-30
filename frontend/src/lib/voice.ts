import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

export const LANGUAGES: [string, string][] = [
  ['en-IN', 'English'], ['kn-IN', 'ಕನ್ನಡ'], ['hi-IN', 'हिन्दी'], ['ta-IN', 'தமிழ்'], ['te-IN', 'తెలుగు'],
  ['ml-IN', 'മലയാളം'], ['mr-IN', 'मराठी'], ['bn-IN', 'বাংলা'], ['gu-IN', 'ગુજરાતી'], ['pa-IN', 'ਪੰਜਾਬੀ'], ['od-IN', 'ଓଡ଼ିଆ'],
];

export const plain = (md: string) =>
  md.replace(/\[S\d+(?:\s*,\s*S\d+)*\]/g, '').replace(/[*_`#>|]+/g, '').replace(/[ \t]+/g, ' ').trim();

export function sentences(text: string): string[] {
  const out: string[] = [];
  for (const s of plain(text).split(/(?<=[.!?।])\s+(?=\S)|\n+/)) {
    const t = s.trim();
    if (!t) continue;
    // keep "et al." / "Fig. 2" style fragments with their neighbour
    if (out.length && (out[out.length - 1].length < 25 || /\b(al|Fig|e\.g|i\.e|vs|Dr)\.$/.test(out[out.length - 1])))
      out[out.length - 1] += ' ' + t;
    else out.push(t);
  }
  return out.flatMap((s) => s.match(/[\s\S]{1,2400}/g) ?? []);
}

export interface Speech {
  id: string | null; index: number; list: string[]; paused: boolean; loading: boolean; error: string;
  play: (id: string, parts: { text: string; language: string }[]) => void;
  toggle: () => void; stop: () => void;
}

/** Sentence-by-sentence synthesis, so the highlighted sentence is exactly the one being spoken. */
export function useSpeech(): Speech {
  const [state, setState] = useState({ id: null as string | null, index: 0, list: [] as string[], paused: false, loading: false, error: '' });
  const run = useRef(0);
  const audio = useRef<HTMLAudioElement | null>(null);
  const stop = useCallback(() => {
    run.current++;
    audio.current?.pause();
    audio.current = null;
    setState((s) => ({ ...s, id: null, list: [], index: 0, paused: false, loading: false }));
  }, []);
  const play = useCallback(async (id: string, parts: { text: string; language: string }[]) => {
    stop();
    const mine = run.current;
    const queue = parts.flatMap((p) => sentences(p.text).map((text) => ({ text, language: p.language })));
    const cache: Promise<{ audio: string; mime: string }>[] = [];
    const fetchAt = (i: number) => {
      if (!queue[i]) return;
      cache[i] ??= api('/speech/speak', 'POST', queue[i]);
      cache[i].catch(() => {});
      return cache[i];
    };
    setState({ id, index: 0, list: queue.map((q) => q.text), paused: false, loading: true, error: '' });
    try {
      for (let i = 0; i < queue.length; i++) {
        const clip = await fetchAt(i)!;
        fetchAt(i + 1);
        if (run.current !== mine) return;
        const el = new Audio(`data:${clip.mime};base64,${clip.audio}`);
        audio.current = el;
        setState((s) => ({ ...s, index: i, loading: false }));
        await new Promise<void>((resolve, reject) => {
          el.onended = () => resolve();
          el.onerror = () => reject(new Error('Audio could not be played'));
          el.play().catch(reject);
        });
        if (run.current !== mine) return;
      }
      stop();
    } catch (e) {
      if (run.current === mine) {
        stop();
        setState((s) => ({ ...s, error: (e as Error).message }));
      }
    }
  }, [stop]);
  const toggle = useCallback(() => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) void el.play();
    else el.pause();
    setState((s) => ({ ...s, paused: el.paused }));
  }, []);
  useEffect(() => stop, [stop]);
  return { ...state, play, toggle, stop };
}

/** Microphone capture. Stops itself at 29 s, the limit of Sarvam's short-audio endpoint. */
export function useRecorder(onDone: (audio: Blob) => void) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState('');
  const rec = useRef<MediaRecorder | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const stop = useCallback(() => {
    if (rec.current?.state === 'recording') rec.current.stop();
  }, []);
  const start = useCallback(async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => chunks.push(e.data);
      const limit = setTimeout(stop, 29000);
      r.onstop = () => {
        clearTimeout(limit);
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        done.current(new Blob(chunks, { type: r.mimeType.split(';')[0] }));
      };
      rec.current = r;
      r.start();
      setRecording(true);
    } catch {
      setError('Microphone access was not available. Allow it in the browser to use voice.');
    }
  }, [stop]);
  useEffect(() => () => {
    done.current = () => {};
    stop();
  }, [stop]);
  return { recording, error, start, stop };
}

export async function transcribe(audio: Blob, language = 'unknown') {
  const form = new FormData();
  form.append('file', audio, 'speech.' + (audio.type.split('/')[1] || 'webm'));
  form.append('language', language);
  return api<{ transcript: string; language: string }>('/speech/transcribe', 'POST', form);
}
