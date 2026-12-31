# Study Rooms

Private rooms where friends read, talk and ask questions about material they choose to share.

## Using a room
1. Under **Study rooms**, find people by name or exact email and send a friend request.
2. Create a room, then invite friends or give them the invitation code.
3. Share documents or notes from the **Shared** panel. **Folio may use it** decides whether the room AI can read each item.
4. Talk in **Together**, ask in **With Folio AI**, or join the voice call.

In a call, **Ask Folio** records a spoken question. The answer is posted in the room and read aloud to everyone on the call.

## Access rules
1. Only members can see a room, its messages or its shared items. Others get `404`.
2. A shared document or note is readable by members only while the share exists.
3. Leaving or being removed deletes that member's shares.
4. The room AI retrieves only from shares switched on for AI, plus the room's discussion. It never reads anyone's library.
5. Copying from a shared note creates a note only in the requester's account, and only after they confirm.

Roles are owner, moderator and member. Owners and moderators can remove members and control who may share.

## How it works

| Concern | Approach |
|---|---|
| Changes | REST under `/api/social` and `/api/rooms`, validated and persisted |
| Delivery | One WebSocket per tab at `/api/ws`. Clients refetch after reconnecting |
| Presence | Held in memory by a single server process |
| Documents | A room upload is a normal upload followed by a share |
| Room AI | The same Sarvam services as the reading studio, with retrieval limited to shared items |
| Voice calls | WebRTC mesh: audio goes browser to browser, the server relays signalling only |
| AI in calls | The server is not a WebRTC peer. Each browser plays the same generated speech |

No Redis, message broker or media server is needed. A mesh suits small groups, so calls are limited to six people.

Code: `backend/app/api/` (`social.py`, `rooms.py`, `room_ai.py`, `realtime.py`), `backend/app/models/rooms.py` and `frontend/src/lib/live.tsx`.

## Data model
`friendships`, `rooms`, `room_members`, `room_shares`, `messages` (room or direct), `read_marks` and `ai_actions`. Tables are created when the server starts.

## WebSocket protocol
The first message must be `{"token": "<JWT>"}`. A bad or missing token closes the socket with code `4401`. The server replies with `ready`, giving the connection's peer ID and ICE servers.

| Client sends | Purpose |
|---|---|
| `call.join`, `call.leave` | Enter or leave a room's voice call |
| `call.mute` | Update the muted state shown to others |
| `call.signal` | Pass an offer, answer or ICE candidate to another participant |
| `call.hush` | Stop the AI's speech for everyone |
| `ping` | Keep the connection alive |

The server sends presence, message and room-change events, plus `call.*` and `ai.*` events for calls.

The REST endpoints are listed in the interactive reference at `/docs` while the server runs.

## Network requirements
- Microphones need a secure page. `localhost` qualifies; other devices need HTTPS.
- Across networks, WebRTC needs STUN. The default is Google's public server; set `ICE_SERVERS` to change it.
- Strict NATs also need a TURN server, which is not provided.

See also [limitations and test coverage](LIMITATIONS.md) and the [setup instructions](../README.md#get-started).
