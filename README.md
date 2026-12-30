<p align="center">
  <img src="docs/assets/folio-banner.svg" alt="Folio. Read. Understand. Connect. Remember." width="100%">
</p>

<p align="center">
  <strong>A multilingual, voice-first reading studio, powered by Sarvam AI, that knows what you have actually read.</strong>
</p>

<p align="center">
  <a href="#product-tour">Product tour</a> ·
  <a href="#what-folio-does">Features</a> ·
  <a href="#study-rooms">Study rooms</a> ·
  <a href="#sarvam-ai-inside">Sarvam AI</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#run-it-locally">Run it</a>
</p>

<!-- DEMO: after recording, replace the src with docs/demo/folio-demo.gif and point the link at the hosted video. -->
<p align="center">
  <a href="docs/demo/STORYBOARD.md">
    <img src="docs/assets/demo-placeholder.svg" alt="Demo video placeholder, linking to the storyboard" width="100%">
  </a>
</p>

## Why Folio

Most document assistants treat everything you upload as something you know. Folio doesn't.

It keeps a reading trail, paragraph by paragraph. When the answer to your question sits in a section you haven't reached, Folio says so, marks the source **not read yet**, and offers to take you there. Explanations cite the page and paragraph they came from, and the document stays at the centre of the screen.

It is built for students, researchers and professionals reading papers, textbooks and lecture notes, in English or in an Indian language.

## Product tour

### Reading Studio and AI companion

![The Reading Studio: a two-column research paper on the left and the companion on the right, explaining that an idea appears on a page the reader has not reached yet.](docs/assets/reading-studio.jpg)

The paper takes most of the screen, with a margin tick beside each paragraph already read. The companion is asked *"Where have I encountered this idea before?"* and answers honestly: not in anything read so far. It points to page 12, paragraph 218, and says it is still unread.

### Knowledge Check

![Feedback on a typed answer: concept, accuracy and completeness scores, missing details, a better answer and links to the source passages.](docs/assets/knowledge-check-feedback.jpg)

An answer is scored separately for concept, accuracy and completeness. Feedback lists what is missing and links to the evidence. Related passages that are still unread are listed apart, as further reading.

![Knowledge Check questions generated from studied paragraphs, each with a box for a typed or spoken answer.](docs/assets/knowledge-check-questions.jpg)

Questions are written only from paragraphs you have studied. Answer by typing, or speak and then edit the transcript.

### Around the page

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/reading-trail.jpg" alt="The Trail panel showing the percentage read, highlights and the read status of each paragraph on the page."><br>
      <strong>Reading Trail</strong><br>
      What has been read, highlighted and bookmarked, paragraph by paragraph. “Understood” is set only by you.
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/notes-and-figure-explanation.jpg" alt="The Notes panel listing a saved figure explanation, a typed note and a saved passage."><br>
      <strong>Notes beside the document</strong><br>
      A saved figure explanation, a note of your own and a saved passage, all linked to this paper.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/visualise-chart.jpg" alt="A bar chart comparing the accuracy of TF-IDF and DistilBERT."><br>
      <strong>Visualise: chart</strong><br>
      Numbers stated in the text, drawn side by side. A passage without comparable numbers gets no chart.
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/visualise-comparison-table.jpg" alt="A two-column table comparing the contributions described on a page."><br>
      <strong>Visualise: comparison table</strong><br>
      A page or selection reorganised into a table you can scan.
    </td>
  </tr>
</table>

## What Folio does

**Read**
- Upload PDF, PNG, JPEG, TXT or Markdown files (up to 30 MB and 120 pages) and organise them under subjects. A document can belong to several.
- Page navigation, zoom, text search, highlights, bookmarks and resume where you left off.
- Scanned pages are read with OCR automatically.

**Understand**
- Select a passage to have it explained, simplified or read aloud.
- Draw a box around a figure or table to have it interpreted.
- Turn a page into a concept map, flowchart, knowledge tree, comparison table or chart.

**Speak**
- Dictate a question and review it before sending, or hold a turn-by-turn spoken conversation and interrupt at any time.
- Spoken answers highlight the current sentence.
- Choose the explanation language. English and Kannada are the tested demonstration languages.

**Connect and remember**
- Search by meaning across every document and note.
- Notes stand on their own: typed, saved from a passage or explanation, or recorded by voice, and linked to any number of documents and subjects.
- Knowledge Check tests you on what you have studied.

### How "read" is decided

A paragraph is credited only while it sits in the central band of a visible tab, with activity in the last 90 seconds. It counts once the accumulated time reaches about one second for every five words (at least 3, at most 20 seconds). This is an on-screen heuristic, not eye tracking.

## Study rooms

Learn together, with a tutor that knows only what the group chose to show it.

- **Friends and private chat.** Friend requests, online status and unread badges.
- **Rooms.** Invitation codes or direct invites, owner and moderator roles, realtime text and voice messages.
- **Shared shelf.** Share documents and notes, preview them, discuss a specific paragraph and search the room.
- **Folio AI in the room.** Cited answers, multiple-choice tests, summaries, concept maps and flowcharts, in the chosen language. Copying from a friend's note into yours always asks you to confirm first.
- **Voice calls.** WebRTC audio for up to six people, with mute and active-speaker display. Tap **Ask Folio** to put a spoken question to the AI; everyone on the call hears the answer.

The room AI reads only items shared into that room with **Folio may use it** ticked, plus the room's discussion. It never reads anyone's library. Removing a share, or leaving the room, ends access.

### Calling from another computer

Browsers allow microphone use only on secure pages. `http://localhost` qualifies, so two browser windows on one machine work as they are. For other devices, serve Folio over HTTPS:

```bash
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --ssl-keyfile key.pem --ssl-certfile cert.pem
```

Use a certificate the other devices trust (for example one made with [mkcert](https://github.com/FiloSottile/mkcert)), and keep the key out of the repository. Audio travels directly between browsers. Across strict networks you also need a TURN server, set through `ICE_SERVERS`.

## Sarvam AI inside

Every call is made by the backend (`backend/app/services/sarvam/`) with a single `SARVAM_API_KEY`. The key never reaches the browser.

| What you see | Model or service | Endpoint |
|---|---|---|
| Explanations, questions, evaluation, diagram data | `sarvam-105b` | `/v2/chat/completions` |
| Figure and table interpretation | `gemma4` | `/v2/chat/completions` |
| Search across documents and notes | `embeddinggemma-2` | `/v2/embeddings` |
| Voice input | `saaras:v4` | `/speech-to-text` |
| Spoken answers | `bulbul:v4-flash` | `/text-to-speech` |
| Translation fallback and formal note translation | `mayura:v1`, `sarvam-translate:v1` | `/translate` |
| OCR for scanned pages | Sarvam Document AI | `/doc-ai/v1/job/parse` |

Document text, selected images and voice recordings are sent to Sarvam to provide these features.

## Architecture

```mermaid
flowchart LR
  UI["React app<br>Library · Studio · Notes · Check"] -->|"REST + JWT"| API["FastAPI"]
  API --> DB[("SQLite<br>text, reading trail,<br>notes, embeddings")]
  API --> FS[("Local files<br>documents, audio")]
  API --> PDF["PyMuPDF<br>paragraph extraction"]
  API --> S["Sarvam APIs"]
  UI <-->|"WebSocket: chat, presence,<br>call signalling"| API
  UI <-.->|"WebRTC audio"| UI2["Other members"]
```

1. **Ingest.** PDF text is split into numbered paragraphs with their positions on the page. Pages without usable text go to Sarvam Document AI. Paragraphs are then embedded.
2. **Track.** The browser reports how long each paragraph stayed in view. The server decides what counts as read.
3. **Answer.** The model receives the selection, neighbouring paragraphs, related passages and notes, each labelled read, understood or unread. The source list and the unread warnings shown in the app come from the database, not from the model.
4. **Render.** Diagram output is schema-constrained and validated, then drawn by fixed components. No model-generated code is executed.

## Technology

| Layer | Used |
|---|---|
| Frontend | React, TypeScript, Vite, PDF.js, React Flow, Mermaid, Recharts |
| Backend | Python 3.12, FastAPI, Pydantic, SQLAlchemy |
| Storage | SQLite and the local filesystem |
| Auth | JWT with bcrypt password hashing |

## Run it locally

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

**macOS or Linux** (developed and tested on Windows)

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

Open <http://localhost:8000> and create an account. One process serves both the API and the app.

For frontend development, keep the backend running and use `npm run dev` in `frontend/` (port 5173, with `/api` proxied to port 8000).

## Configuration

Set these in `backend/.env`, which Git ignores.

| Variable | Required | Purpose |
|---|---|---|
| `SARVAM_API_KEY` | Yes | Used for every Sarvam service |
| `JWT_SECRET` | No | Signs sessions. Generated and stored in `backend/uploads/` when unset |
| `DATABASE_URL` | No | SQLAlchemy URL. Defaults to `backend/folio.db` |
| `FOLIO_DATA` | No | Folder for uploads and recordings. Defaults to `backend/uploads` |
| `ICE_SERVERS` | No | JSON list of WebRTC ICE servers. Defaults to Google's public STUN server |

## Limitations

- Runs locally; there is no hosted deployment.
- Voice recordings stop at 29 seconds.
- Speech highlighting follows sentences, not individual words.
- OCR jobs are submitted as English, so scans in other languages may read less accurately.
- Model feedback and explanations can be wrong. Check them against the linked passages.
- Study rooms run on a single server process, and calls are limited to six people.

See [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md) for the full list and test coverage.

## Contributing

Issues and pull requests are welcome.

1. Fork the repository and create a branch from `main`.
2. Keep Sarvam calls inside `backend/app/services/sarvam/`, and never expose credentials to the frontend.
3. Don't add mocked AI responses or controls that do nothing. A failed service should show an honest error.
4. Run `npm run build` in `frontend/`, which also type-checks.
5. With the backend running, run the end-to-end test against a multi-page research paper of your own. It calls the real APIs and uses credits.

```powershell
cd backend
.\.venv\Scripts\python tests\smoke.py http://127.0.0.1:8000 C:\path\to\paper.pdf
.\.venv\Scripts\python tests\rooms_test.py     # Study Rooms, on a temporary database
.\.venv\Scripts\python tests\delete_race.py
```

Please never include API keys, databases or private documents in a commit or an issue.
