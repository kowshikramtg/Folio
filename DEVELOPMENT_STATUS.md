# Folio development status (29 Dec 2026)

## Completed
- **Library:** accounts (JWT), upload (PDF, PNG/JPEG, TXT/MD), subjects (many-to-many), search, progress, resume.
- **Reading Studio:** PDF.js rendering, page jump, zoom, text search, selection, highlights, bookmarks, resume position, figure selection.
- **Reading intelligence:** dwell-time tracking, visited pages, read / understood / unread per paragraph.
- **Assistant:** context from selection, neighbours, history, library and notes; cited sources; unread material flagged from data, not by the model.
- **Speech:** dictate with review, turn-based spoken conversation with interruption, sentence-level highlight.
- **Notes:** manual, passage, explanation and voice notes (audio kept); multiple documents and subjects; search; source navigation; formal translation.
- **Retrieval:** persistent paragraph and note embeddings.
- **OCR:** automatic for pages without usable text; manual re-read of a page before reading starts.
- **Visualisations:** concept map, tree (React Flow), flowchart (Mermaid), comparison table, chart (Recharts); validated JSON only.
- **Knowledge Check:** questions from studied paragraphs only, text or voice answers, three scores, misconceptions, evidence links.

## Study Rooms (30 Dec 2026)
Design: `docs/STUDY_ROOMS.md`.

- **Phase 1:** user search, friend requests, presence, private chat, unread badges, rooms, invite codes, friend invites, roles, realtime chat.
- **Phase 2:** shared documents, images and notes, preview, paragraph discussion, voice messages, room search.
- **Phase 3:** room-scoped retrieval, cited answers, tests, summaries, concept maps and flowcharts, confirm-before-copy.
- **Phase 4:** WebRTC mesh call, mute, leave, active speakers, spoken AI answers heard by all, reconnection.
- **Phase 5:** access-control tests, browser tests, mobile layout.

Test results:
- `tests/rooms_test.py`: all checks passed with real Sarvam calls (friends, access control, sockets, signalling, sharing, room AI).
- Headless Edge: two users through chat, sharing, AI, live call with audio received on both sides, reconnect and 390 px layout; three-way call checked separately.
- `tests/delete_race.py`, the original smoke test and the reading-app walkthrough pass after the changes.
- **Not tested:** calls between separate devices or networks, real microphones and speakers, more than three participants.

Limitations:
- Folio joins calls by push-to-ask (**Ask Folio**). It is not an always-listening audio participant.
- No TURN server; other devices need HTTPS for the microphone.
- One server process: presence and rate limits are held in memory.
- Inviting a friend adds them straight away; they can leave.
- Private conversations are not searchable. Room history loads the latest 300 messages.
- Voice messages are limited to 29 s. Recordings from deleted rooms stay on disk.
- Sharing a note shares its text and quotes, not its recording.
- Opening a shared document does not count towards reading progress.

## In progress
Nothing.

## Remaining
- Avatar (P2): not built.
- Deployment.

## Known limitations
- Voice recordings stop at 29 s (short-audio STT endpoint).
- Highlighting during speech is per sentence, not per word.
- OCR is submitted with language `en-IN`; other-language scans may read less accurately.
- Table and heading detection in native PDFs is heuristic.
- A 33-page paper takes roughly 45 s to process before it opens; search indexing follows.
- The model sometimes uses a citation number as a word ("the explanation in 2").
- Kannada replies that drift to English are translated by Mayura as a fallback.
- Changing the database schema requires deleting `backend/folio.db` (no migrations).
- The frontend's Studio bundle is large (~950 kB, mostly diagram libraries).

## API integration status
Verified with live calls: sarvam-105b (text and JSON schema), gemma4 (image), embeddinggemma-2, saaras:v4, bulbul:v4-flash (en-IN, kn-IN), mayura:v1, sarvam-translate:v1, Document AI parse.
Languages other than English, Kannada and Hindi (translation) have not been exercised.

## Test results
- `backend/tests/smoke.py`: 22/22 passed against real Sarvam services (20:41 IST), including OCR of an image-only upload.
- Headless Edge walkthroughs: sign-in, upload, reading progress, explain, listen, dictation and conversation (recorded-audio microphone), notes, voice note, search, figure, diagrams, knowledge check, highlight, bookmark, resume, 390 px layout.
- Not tested: a physical microphone and speakers, Firefox, Safari, real phones.

## Deployment status
Local only. `npm run build`, then one uvicorn process serves app and API. Set `JWT_SECRET` for a hosted deployment, serve over HTTPS (required for the microphone) and keep `backend/uploads` and `folio.db` on persistent disk.
