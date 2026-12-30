import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/newsreader';
import '@fontsource-variable/newsreader/wght-italic.css';
import '@fontsource/noto-sans-devanagari/400.css';
import '@fontsource/noto-sans-kannada/400.css';
import { Component, createContext, lazy, ReactNode, Suspense, useContext, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Busy } from './components/ui';
import { token } from './lib/api';
import { LiveProvider, useLive } from './lib/live';
import { LANGUAGES } from './lib/voice';
import Auth from './pages/Auth';
import Library from './pages/Library';
import './styles.css';

const Studio = lazy(() => import('./pages/Studio'));
const Notes = lazy(() => import('./pages/Notes'));
const NoteEditor = lazy(() => import('./pages/NoteEditor'));
const Check = lazy(() => import('./pages/Check'));
const Rooms = lazy(() => import('./pages/Rooms'));
const Room = lazy(() => import('./pages/Room'));
const Messages = lazy(() => import('./pages/Messages'));

function RoomsLink() {
  const { badge, call } = useLive();
  return <NavLink to="/rooms">Study rooms{badge > 0 && <span className="count">{badge}</span>}{call.room && <span className="live" title="You are in a call"> ●</span>}</NavLink>;
}

/** Keeps a way back to an ongoing call while reading elsewhere. */
function CallPill() {
  const { call } = useLive();
  const path = useLocation().pathname;
  if (!call.room || path === `/rooms/${call.room}`) return null;
  return (
    <div className="callpill">
      <Link to={`/rooms/${call.room}`}>● In a call: return to room</Link>
      <button onClick={call.toggleMute}>{call.muted ? 'Unmute' : 'Mute'}</button>
      <button onClick={call.leave}>Leave</button>
    </div>
  );
}

const Language = createContext<[string, (l: string) => void]>(['en-IN', () => {}]);
export const useLanguage = () => useContext(Language);

function App() {
  const [signedIn, setSignedIn] = useState(!!token.get());
  const [language, setLanguage] = useState(localStorage.getItem('folio.language') || 'en-IN');
  const reading = /^\/(read|rooms|messages)\/./.test(useLocation().pathname);
  const set = (l: string) => { localStorage.setItem('folio.language', l); setLanguage(l); };
  if (!signedIn) return <Auth onDone={() => setSignedIn(true)} />;
  return (
    <Language.Provider value={[language, set]}>
    <LiveProvider>
      <div className={`app ${reading ? 'reading' : ''}`}>
        <header className="top">
          <Link to="/" className="brand"><img src="/folio.svg" alt="" />Folio</Link>
          <nav>
            <NavLink to="/" end>Library</NavLink>
            <NavLink to="/notes">Notes</NavLink>
            <NavLink to="/check">Knowledge check</NavLink>
            <RoomsLink />
          </nav>
          <label className="lang">
            <span>Explain in</span>
            <select value={language} onChange={(e) => set(e.target.value)}>
              {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </label>
          <button className="link" onClick={() => { token.set(null); setSignedIn(false); }}>Sign out</button>
        </header>
        <Suspense fallback={<Busy label="Opening…" />}>
          <Routes>
            <Route path="/" element={<Library />} />
            <Route path="/read/:id" element={<Studio />} />
            <Route path="/notes" element={<Notes />} />
            <Route path="/notes/:id" element={<NoteEditor />} />
            <Route path="/check" element={<Check />} />
            <Route path="/rooms" element={<Rooms />} />
            <Route path="/rooms/:id" element={<Room />} />
            <Route path="/messages/:id" element={<Messages />} />
            <Route path="*" element={<Library />} />
          </Routes>
        </Suspense>
        <CallPill />
      </div>
    </LiveProvider>
    </Language.Provider>
  );
}

class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render() {
    return this.state.failed
      ? <main className="studio-load"><h2>Something went wrong on this screen.</h2><button onClick={() => location.assign('/')}>Return to the library</button></main>
      : this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(<Guard><BrowserRouter><App /></BrowserRouter></Guard>);
