import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, token } from './api';
import { Speech, useSpeech } from './voice';

export interface Participant { peer: string; user_id: number; name: string; muted: boolean }
type Handler = (event: any) => void;

interface Live {
  connected: boolean; badge: number; refreshBadge: () => void;
  subscribe: (h: Handler) => () => void;
  call: {
    room: number | null; joining: boolean; muted: boolean; error: string; peer: string;
    rosters: Record<number, Participant[]>; speaking: Set<string>; states: Record<string, string>;
    join: (room: number) => void; leave: () => void; toggleMute: () => void; hush: () => void;
    seed: (room: number, list: Participant[]) => void;
  };
  aiVoice: Speech;
}

const Context = createContext<Live>(null!);
export const useLive = () => useContext(Context);

export function useEvents(handler: Handler) {
  const { subscribe } = useLive();
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => subscribe((e) => ref.current(e)), [subscribe]);
}

interface Peer { pc: RTCPeerConnection; audio: HTMLAudioElement; pending: RTCIceCandidateInit[]; analyser?: AnalyserNode }

/** One socket per tab for events, plus a WebRTC mesh for the voice call. The call survives page changes. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const [connected, setConnected] = useState(false);
  const [badge, setBadge] = useState(0);
  const [room, setRoom] = useState<number | null>(null);
  const [joining, setJoining] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState('');
  const [peerId, setPeerId] = useState('');
  const [rosters, setRosters] = useState<Record<number, Participant[]>>({});
  const [speaking, setSpeaking] = useState<Set<string>>(new Set());
  const [states, setStates] = useState<Record<string, string>>({});
  const aiVoice = useSpeech();

  const ws = useRef<WebSocket | null>(null);
  const handlers = useRef(new Set<Handler>());
  const peers = useRef(new Map<string, Peer>());
  const mic = useRef<MediaStream | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const myAnalyser = useRef<AnalyserNode | null>(null);
  const roomRef = useRef<number | null>(null);
  const mutedRef = useRef(false);
  const selfRef = useRef('');
  const ice = useRef<RTCIceServer[]>([]);
  const voiceRef = useRef(aiVoice);
  voiceRef.current = aiVoice;

  const send = useCallback((msg: object) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(msg));
  }, []);
  const subscribe = useCallback((h: Handler) => {
    handlers.current.add(h);
    return () => void handlers.current.delete(h);
  }, []);
  const refreshBadge = useCallback(() => {
    Promise.all([api('/social/friends'), api<any[]>('/rooms')]).then(([f, r]) =>
      setBadge(f.incoming.length + f.friends.reduce((n: number, x: any) => n + x.unread, 0) + r.reduce((n, x) => n + x.unread, 0))).catch(() => {});
  }, []);

  const drop = useCallback((id: string) => {
    const p = peers.current.get(id);
    if (!p) return;
    p.pc.close();
    p.audio.srcObject = null;
    peers.current.delete(id);
    setStates((s) => { const { [id]: _, ...rest } = s; return rest; });
  }, []);

  const teardown = useCallback(() => {
    [...peers.current.keys()].forEach(drop);
    mic.current?.getTracks().forEach((t) => t.stop());
    mic.current = null;
    void ctx.current?.close();
    ctx.current = null;
    myAnalyser.current = null;
    roomRef.current = null;
    setRoom(null);
    setJoining(false);
    setSpeaking(new Set());
    voiceRef.current.stop();
  }, [drop]);

  const analyse = (stream: MediaStream) => {
    const a = ctx.current!.createAnalyser();
    a.fftSize = 512;
    ctx.current!.createMediaStreamSource(stream).connect(a);
    return a;
  };

  const connectPeer = useCallback((id: string) => {
    drop(id);
    const pc = new RTCPeerConnection({ iceServers: ice.current });
    const peer: Peer = { pc, audio: new Audio(), pending: [] };
    peer.audio.autoplay = true;
    peers.current.set(id, peer);
    mic.current!.getTracks().forEach((t) => pc.addTrack(t, mic.current!));
    pc.onicecandidate = (e) => e.candidate && send({ type: 'call.signal', to: id, data: { candidate: e.candidate } });
    pc.ontrack = (e) => {
      peer.audio.srcObject = e.streams[0];
      void peer.audio.play().catch(() => setError('Your browser blocked call audio. Click anywhere, then rejoin.'));
      if (ctx.current) peer.analyser = analyse(e.streams[0]);
    };
    pc.onconnectionstatechange = () => setStates((s) => ({ ...s, [id]: pc.connectionState }));
    return peer;
  }, [drop, send]);

  const signal = useCallback(async (from: string, data: any) => {
    let peer = peers.current.get(from);
    if (data.description?.type === 'offer') peer = connectPeer(from);
    if (!peer) return;
    if (data.description) {
      await peer.pc.setRemoteDescription(data.description);
      for (const c of peer.pending.splice(0)) await peer.pc.addIceCandidate(c);
      if (data.description.type === 'offer') {
        await peer.pc.setLocalDescription(await peer.pc.createAnswer());
        send({ type: 'call.signal', to: from, data: { description: peer.pc.localDescription } });
      }
    } else if (data.candidate) {
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate);
      else peer.pending.push(data.candidate);
    }
  }, [connectPeer, send]);

  const onEvent = useCallback((e: any) => {
    if (e.type === 'ready') {
      selfRef.current = e.peer;
      setPeerId(e.peer);
      ice.current = e.ice;
      // after a dropped connection, peers are stale: rebuild the call
      if (roomRef.current && mic.current) { [...peers.current.keys()].forEach(drop); send({ type: 'call.join', room_id: roomRef.current }); }
    } else if (e.type === 'call.joined' && e.room_id === roomRef.current) {
      setJoining(false);
      send({ type: 'call.mute', muted: mutedRef.current });
      e.peers.forEach(async (p: Participant) => {
        const { pc } = connectPeer(p.peer);
        await pc.setLocalDescription(await pc.createOffer());
        send({ type: 'call.signal', to: p.peer, data: { description: pc.localDescription } });
      });
    } else if (e.type === 'call.signal') void signal(e.from, e.data).catch(() => setError('Could not connect to a participant.'));
    else if (e.type === 'call.left') drop(e.peer);
    else if (e.type === 'call.roster') setRosters((r) => ({ ...r, [e.room_id]: e.participants }));
    else if (e.type === 'call.full') { teardown(); setError(`This call is full (${e.max} people).`); }
    else if (e.type === 'call.kicked') { teardown(); setError('You were removed from the room.'); }
    else if (e.type === 'ai.speak' && e.room_id === roomRef.current) voiceRef.current.play(`ai-${e.message_id}`, [{ text: e.text, language: e.language }]);
    else if (e.type === 'ai.hush') voiceRef.current.stop();
    if (['dm', 'room.message', 'friends', 'room'].includes(e.type)) refreshBadge();
    handlers.current.forEach((h) => h(e));
  }, [connectPeer, drop, refreshBadge, send, signal, teardown]);

  useEffect(() => {
    let closed = false;
    let retry = 1000;
    let timer: number;
    const open = () => {
      const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws`);
      ws.current = socket;
      socket.onopen = () => socket.send(JSON.stringify({ token: token.get() }));
      socket.onmessage = (m) => {
        const e = JSON.parse(m.data);
        if (e.type === 'ready') { retry = 1000; setConnected(true); refreshBadge(); }
        onEvent(e);
      };
      socket.onclose = (ev) => {
        setConnected(false);
        if (closed || ev.code === 4401) return;
        timer = window.setTimeout(open, retry);
        retry = Math.min(retry * 2, 15000);
      };
    };
    open();
    const ping = window.setInterval(() => send({ type: 'ping' }), 25000);
    return () => { closed = true; clearTimeout(timer); clearInterval(ping); ws.current?.close(); teardown(); };
  }, []);

  useEffect(() => {
    if (!room) return;
    const buf = new Uint8Array(256);
    const loud = (a?: AnalyserNode | null) => {
      if (!a) return false;
      a.getByteTimeDomainData(buf.subarray(0, a.frequencyBinCount));
      let sum = 0;
      for (let i = 0; i < a.frequencyBinCount; i++) sum += (buf[i] - 128) ** 2;
      return Math.sqrt(sum / a.frequencyBinCount) > 6;
    };
    const t = setInterval(() => {
      const now = new Set<string>();
      if (!mutedRef.current && loud(myAnalyser.current)) now.add(selfRef.current);
      peers.current.forEach((p, id) => loud(p.analyser) && now.add(id));
      setSpeaking((old) => (old.size === now.size && [...now].every((x) => old.has(x)) ? old : now));
    }, 200);
    return () => clearInterval(t);
  }, [room]);

  const join = useCallback(async (target: number) => {
    teardown();
    setError('');
    setJoining(true);
    try {
      mic.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      setJoining(false);
      setError('Microphone access was not available. Voice calls need permission, on localhost or HTTPS.');
      return;
    }
    ctx.current = new AudioContext();
    myAnalyser.current = analyse(mic.current);
    roomRef.current = target;
    mutedRef.current = false;
    setMuted(false);
    setRoom(target);
    send({ type: 'call.join', room_id: target });
  }, [send, teardown]);
  const leave = useCallback(() => { send({ type: 'call.leave' }); teardown(); }, [send, teardown]);
  const toggleMute = useCallback(() => {
    mutedRef.current = !mutedRef.current;
    mic.current?.getAudioTracks().forEach((t) => (t.enabled = !mutedRef.current));
    setMuted(mutedRef.current);
    send({ type: 'call.mute', muted: mutedRef.current });
  }, [send]);
  const hush = useCallback(() => { voiceRef.current.stop(); send({ type: 'call.hush' }); }, [send]);
  const seed = useCallback((r: number, list: Participant[]) => setRosters((all) => ({ ...all, [r]: list })), []);

  return (
    <Context.Provider value={{ connected, badge, refreshBadge, subscribe, aiVoice,
      call: { room, joining, muted, error, peer: peerId, rosters, speaking, states, join, leave, toggleMute, hush, seed } }}>
      {children}
    </Context.Provider>
  );
}
