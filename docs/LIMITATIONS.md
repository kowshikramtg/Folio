# Limitations and test coverage

## Reading and notes
- Voice recordings stop at 29 seconds (short-audio speech-to-text endpoint).
- Highlighting during speech is per sentence, not per word.
- OCR is submitted with language `en-IN`; scans in other languages may read less accurately.
- Table and heading detection in native PDFs is heuristic.
- Long documents take time to open: a 33-page paper took about 45 seconds, with search indexing following.
- The model sometimes uses a citation number as a word ("the explanation in 2").
- Kannada replies that drift into English are translated by Mayura as a fallback.

## Study rooms
- Folio joins calls by push-to-ask (**Ask Folio**). It is not an always-listening participant.
- Calls use a WebRTC mesh, limited to six people.
- No TURN server is provided. Devices other than `localhost` need HTTPS for the microphone.
- One server process: presence and rate limits are held in memory.
- Inviting a friend adds them straight away; they can leave.
- Private conversations are not searchable. Room history loads the latest 300 messages.
- Recordings from deleted rooms stay on disk.
- Sharing a note shares its text and quotes, not its recording.
- Opening a shared document does not count towards reading progress.

## Project
- Local use only; there is no hosted deployment. For one, set `JWT_SECRET`, serve over HTTPS, and keep the database and uploads folder on persistent disk.
- No database migrations. A change to an existing table requires deleting `backend/folio.db`, which erases local data.
- The reading screen's frontend bundle is large (about 950 kB, mostly diagram libraries).

## What has been tested
- Developed and tested on Windows with Python 3.12, using headless Microsoft Edge for browser walkthroughs. The macOS and Linux instructions have not been run.
- Sarvam integrations verified with live calls: `sarvam-105b`, `gemma4`, `embeddinggemma-2`, `saaras:v4`, `bulbul:v4-flash` (English and Kannada), `mayura:v1`, `sarvam-translate:v1` and Document AI.
- API tests are in `backend/tests/`. There are no frontend unit tests; `npm run build` type-checks the frontend.
- **Not tested:** physical microphones and speakers, Firefox, Safari, real phones, calls between separate devices or networks, more than three people in a call, and languages other than English, Kannada and Hindi (translation only).
