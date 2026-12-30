# Study Rooms: assessment and design

## Existing architecture (what gets reused)
| Piece | Today | Reuse in rooms |
|---|---|---|
| Auth | JWT bearer, `current_user` | Same for REST; the WebSocket authenticates with the same token in its first message |
| Database | SQLite + SQLAlchemy, `create_all` | **New tables only**; no existing column changes, so current data is untouched |
| Documents | Upload, extraction, OCR, paragraphs, embeddings | A room upload is a normal upload followed by a share |
| Ownership | Every query filters by `user_id` | Unchanged. Sharing is an explicit, revocable read grant |
| Notes | Independent, embedded | Shared by reference, read-only to others |
| AI | Sarvam chat, embeddings, language fallback, validated visuals | Room-scoped retrieval over shared items only |
| Voice | Saaras STT, Bulbul TTS, `useRecorder` | Voice messages, spoken questions and answers |

## Database additions
`friendships`, `rooms`, `room_members`, `room_shares`, `messages` (room or direct), `read_marks`, `ai_actions`.

## API and realtime
- REST for every change (validated, persisted), under `/api/social` and `/api/rooms`.
- One WebSocket per tab, `/api/ws`, for delivery: messages, presence, friend and room changes, call signalling, spoken AI answers.
- On reconnect the client refetches, so nothing is lost if the socket drops.

## Technology decisions
- **FastAPI WebSockets**, already installed with `uvicorn[standard]`. No Redis or broker: one server process holds presence in memory.
- **WebRTC mesh** for voice: audio flows browser to browser, the server only relays signalling. Suits study groups of up to about 6. A media server would cost far more memory and disk.
- **AI in calls:** the server is not a WebRTC peer. A participant asks by voice, the server transcribes and answers, and every participant's browser speaks the same Bulbul audio.
- **No new backend or frontend packages.**

## Access rules
1. Only members can see a room, its messages or its resources. Others get 404.
2. A shared document or note is readable by members only while the share exists.
3. Leaving or being removed deletes that member's shares.
4. The room AI retrieves only from shares switched on for AI. It never reads anyone's library.
5. The AI creates things only in the requester's own notes, and only after confirmation.

## Phases
1. Friends, rooms, invite codes, realtime chat.
2. Shared documents and notes, preview, paragraph discussion, voice messages, search.
3. Room AI: cited answers, tests, summaries, maps, confirmed actions.
4. Live voice calls with AI participation.
5. Access-control tests, browser tests, mobile layout, documentation.

## Infrastructure
Microphones need a secure page: `localhost` works, other devices need HTTPS.
Across different networks WebRTC needs STUN (default: Google's public server, set `ICE_SERVERS` to change) and, behind strict NATs, a TURN server, which is not provided.

## Setup
No new packages. New tables are created automatically when the server starts. After updating, rebuild the frontend (`npm run build`) and restart the backend. See the README for HTTPS and `ICE_SERVERS`.
