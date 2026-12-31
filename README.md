<p align="center">
  <img src="docs/assets/folio-banner.svg" alt="Folio. Read. Understand. Connect. Remember." width="100%">
</p>
<h3 align="center">A multilingual, voice-first reading studio that knows what you have actually read.</h3>

<p align="center">
  <a href="#what-you-can-do">Capabilities</a> ·
  <a href="#study-rooms">Study rooms</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="#contributing">Contributing</a>
</p>

Most document assistants treat everything you upload as something you know. **Folio doesn't.**

It keeps a reading trail, paragraph by paragraph. When an answer sits in a section you haven't reached, Folio says so, marks the source **not read yet** and offers to take you there. Built for students, researchers and professionals, and powered by [Sarvam AI](https://www.sarvam.ai) for English and Indian languages.

<p align="center">
  <a href="https://www.youtube.com/watch?v=jUZyMDhDsAo">
    <img src="docs/assets/folio-demo.gif" alt="Animated preview of Folio: explaining a selected passage and a figure, drawing a comparison table and joining a study room call. Opens the full demo on YouTube." width="100%">
  </a>
  <br>
  <a href="https://www.youtube.com/watch?v=jUZyMDhDsAo"><strong>Watch the full demo on YouTube</strong></a>
  <br>
  <sub>Document shown: Vaswani et al., <a href="https://arxiv.org/abs/1706.03762">Attention Is All You Need</a></sub>
</p>


## What you can do

### Read with the page in front of you
Upload PDFs, images, text or Markdown, and organise them by subject. Search, highlight, bookmark and pick up where you left off. Scanned pages are read with OCR.

### Ask, and see where the answer came from
Select a passage to have it explained or simplified, or draw a box around a figure to have it interpreted. Explanations cite the page and paragraph.

### Talk instead of typing
Dictate a question or hold a spoken conversation, and interrupt whenever you like. Spoken answers highlight the current sentence. English and Kannada are the tested demonstration languages.

### See the shape of an idea
Turn a page into a concept map, flowchart, knowledge tree, comparison table or chart.

### Remember what you studied
Save typed, quoted or voice notes, search them by meaning alongside your documents, and take a Knowledge Check built only from what you have studied.

## Study rooms

**Learn together, with a tutor that knows only what the group chose to show it.**

- **Meet.** Add friends, chat privately, and open rooms with invitation codes and moderator roles.
- **Share.** Put documents and notes on a shared shelf, and discuss a specific paragraph in text or voice messages.
- **Ask together.** Folio gives cited answers, sets tests, summarises the discussion and draws concept maps.
- **Talk live.** Voice calls for up to six people. Tap **Ask Folio** and everyone hears the answer.

The room AI reads only items shared into that room with **Folio may use it** ticked, plus the room's discussion. It never reads anyone's library. Removing a share, or leaving the room, ends access.

[Read the Study Rooms design](docs/STUDY_ROOMS.md)

## Architecture

```mermaid
flowchart TB
  UI["React app"] -->|"REST + JWT"| API["FastAPI"]
  UI <-->|"WebSocket: chat, presence,<br>call signalling"| API
  UI <-.->|"WebRTC audio"| PEERS["Other room members"]
  API --> DB[("SQLite<br>text, reading trail,<br>notes, embeddings")]
  API --> FS[("Local files<br>documents, audio")]
  API --> PDF["PyMuPDF<br>paragraph extraction"]
  API --> S["Sarvam APIs"]
```

1. **Ingest.** PDF text is split into numbered paragraphs with their positions on the page. Pages without usable text go to Sarvam Document AI. Paragraphs are then embedded.
2. **Track.** The browser reports how long each paragraph stayed in view. The server decides what counts as read.
3. **Answer.** The model receives the selection, neighbouring paragraphs, related passages and notes, each labelled read, understood or unread. The source list and unread warnings come from the database, not from the model.
4. **Render.** Diagram output is schema-constrained and validated, then drawn by fixed components. No model-generated code is executed.

<details>
<summary><strong>How "read" is decided</strong></summary>

<br>

A paragraph is credited only while it sits in the central band of a visible tab, with activity in the last 90 seconds. It counts once the accumulated time reaches about one second for every five words (at least 3, at most 20 seconds). This is an on-screen heuristic, not eye tracking.

</details>

## Technology

| Layer | Used |
|---|---|
| Frontend | React, TypeScript, Vite, PDF.js, React Flow, Mermaid, Recharts |
| Backend | Python 3.12, FastAPI, Pydantic, SQLAlchemy |
| Storage | SQLite and the local filesystem |
| Auth | JWT with bcrypt password hashing |

### Sarvam AI

The backend makes every call with a single `SARVAM_API_KEY`. The key never reaches the browser.

| Used for | Model or service |
|---|---|
| Explanations, questions, evaluation, diagrams | `sarvam-105b` |
| Figure and table interpretation | `gemma4` |
| Search by meaning | `embeddinggemma-2` |
| Voice input | `saaras:v4` |
| Spoken answers | `bulbul:v4-flash` |
| Translation | `mayura:v1`, `sarvam-translate:v1` |
| OCR for scanned pages | Sarvam Document AI |

Document text, selected images and voice recordings are sent to Sarvam to provide these features.

## Get started

**You need** Python 3.12, Node.js 20.19+ or 22.12+, and a [Sarvam API key](https://dashboard.sarvam.ai).

```bash
git clone https://github.com/kowshikramtg/Folio.git
cd Folio
```

**Windows (PowerShell)**

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env      # then add your key to .env

cd ..\frontend
npm ci
npm run build

cd ..\backend
.\.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

<details>
<summary><strong>macOS or Linux</strong> (developed and tested on Windows)</summary>

```bash
cd backend
python3.12 -m venv .venv
./.venv/bin/python -m pip install -r requirements.txt
cp .env.example .env        # then add your key to .env

cd ../frontend
npm ci
npm run build

cd ../backend
./.venv/bin/python -m uvicorn app.main:app --port 8000
```

</details>

Open <http://localhost:8000> and create an account. One process serves both the API and the app, with interactive API reference at <http://localhost:8000/docs>.

For frontend development, keep the backend running and use `npm run dev` in `frontend/` (port 5173, with `/api` proxied to port 8000).

### Configuration

Set these in `backend/.env`, using [`backend/.env.example`](backend/.env.example) as the template. Git ignores `.env`; never commit it.

| Variable | Required | Purpose |
|---|---|---|
| `SARVAM_API_KEY` | Yes | Used for every Sarvam service |
| `JWT_SECRET` | No | Signs sessions. Generated and stored in `backend/uploads/` when unset |
| `DATABASE_URL` | No | SQLAlchemy URL. Defaults to `backend/folio.db` |
| `FOLIO_DATA` | No | Folder for uploads and recordings. Defaults to `backend/uploads` |
| `ICE_SERVERS` | No | JSON list of WebRTC ICE servers. Defaults to Google's public STUN server |

<details>
<summary><strong>Voice calls from another computer</strong></summary>

<br>

Browsers allow microphone use only on secure pages. `http://localhost` qualifies, so two browser windows on one machine work as they are. For other devices, serve Folio over HTTPS, running this in `backend/` with the virtual environment's Python:

```bash
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --ssl-keyfile key.pem --ssl-certfile cert.pem
```

Use a certificate the other devices trust (for example one made with [mkcert](https://github.com/FiloSottile/mkcert)), and keep the key out of the repository. Audio travels directly between browsers. Across strict networks you also need a TURN server, set through `ICE_SERVERS`.

</details>

## Contributing

Issues and pull requests are welcome.

1. Fork the repository and create a branch from `main`.
2. Keep Sarvam calls inside `backend/app/services/sarvam/`, and never expose credentials to the frontend.
3. Don't add mocked AI responses or controls that do nothing. A failed service should show an honest error.
4. Run `npm run build` in `frontend/`, which also type-checks.
5. Run the tests below. They call the real Sarvam APIs and use credits. `smoke.py` needs the backend running and a text PDF of several pages; the other two start their own temporary database.

```powershell
cd backend
.\.venv\Scripts\python tests\smoke.py http://127.0.0.1:8000 C:\path\to\paper.pdf
.\.venv\Scripts\python tests\rooms_test.py     # add --no-ai to skip the AI checks
.\.venv\Scripts\python tests\delete_race.py
```

Please never include API keys, databases or private documents in a commit or an issue.

## Limitations

Folio runs locally; there is no hosted deployment. Model explanations and feedback can be wrong, so check them against the linked passages. See [all limitations and test coverage](docs/LIMITATIONS.md).

## Licence

No licence has been chosen yet. Until a licence file is added, default copyright applies.

The PDF library used by the backend, [PyMuPDF](https://pymupdf.readthedocs.io), is dual-licensed under AGPL-3.0 and a commercial licence from Artifex. Check its terms before you distribute or host Folio.

---

<p align="center">
  If Folio is useful to you, a star helps others find it.
</p>
