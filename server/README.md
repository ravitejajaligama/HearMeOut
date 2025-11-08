# HearMeOut - Server API

Complete backend API for HearMeOut accessibility platform with Authentication, User Profile Management, and Meeting Management.

## Quick Start

```bash
cd server
npm install
cp env.example .env
# Edit .env with your MongoDB URI and secrets
npm run dev
```

Then visit: http://localhost:4000/health

---

## 📚 Documentation

### Authentication & Profile Management

- See [README_AUTH.md](./README_AUTH.md) for complete authentication API documentation

### Meeting Management

The Meeting Management API provides endpoints for creating, joining, and managing video meetings with WebRTC signaling support.

#### Create Meeting

```bash
curl -X POST http://localhost:4000/meetings/create \
  -H "Authorization: Bearer <userToken>" \
  -H "Content-Type: application/json" \
  -d '{"title":"Team Sync","isPublic":false}'
```

**Response (201):**

```json
{
  "meeting": {
    "id": "...",
    "meetingId": "ABC1234567",
    "title": "Team Sync",
    "host": "user-id",
    "isActive": true,
    "isPublic": false,
    "createdAt": "2025-10-30T..."
  },
  "joinToken": "eyJhbG...",
  "peerJoinToken": "eyJhbG..."
}
```

#### Join Meeting

**Public Meeting (with auth):**

```bash
curl -X POST http://localhost:4000/meetings/ABC1234567/join \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{}'
```

**Public Meeting (guest):**

```bash
curl -X POST http://localhost:4000/meetings/ABC1234567/join \
  -H "Content-Type: application/json" \
  -d '{"name":"Guest User"}'
```

**Private Meeting:**

```bash
curl -X POST http://localhost:4000/meetings/ABC1234567/join \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"joinToken":"<joinToken>"}'
```

**Response (200):**

```json
{
  "meeting": {
    "meetingId": "ABC1234567",
    "title": "Team Sync",
    "isActive": true
  },
  "peerJoinToken": "eyJhbG...",
  "participant": {
    "name": "User Name",
    "role": "participant",
    "muted": false,
    "joinedAt": "2025-10-30T..."
  },
  "iceServers": []
}
```

#### Get Participants

```bash
curl http://localhost:4000/meetings/ABC1234567/participants \
  -H "Authorization: Bearer <token>"
```

**Response (200):**

```json
{
  "participants": [
    {
      "name": "Host User",
      "role": "host",
      "muted": false,
      "joinedAt": "2025-10-30T..."
    }
  ]
}
```

#### Meeting Controls

**Mute/Unmute:**

```bash
# Mute self
curl -X POST http://localhost:4000/meetings/ABC1234567/controls \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"action":"mute"}'

# Host mutes participant
curl -X POST http://localhost:4000/meetings/ABC1234567/controls \
  -H "Authorization: Bearer <hostToken>" \
  -H "Content-Type: application/json" \
  -d '{"action":"mute","targetParticipantId":"participant-id"}'
```

**End Meeting (host only):**

```bash
curl -X POST http://localhost:4000/meetings/ABC1234567/controls \
  -H "Authorization: Bearer <hostToken>" \
  -H "Content-Type: application/json" \
  -d '{"action":"end"}'
```

**Recording (host only):**

```bash
# Start recording
curl -X POST http://localhost:4000/meetings/ABC1234567/controls \
  -H "Authorization: Bearer <hostToken>" \
  -H "Content-Type: application/json" \
  -d '{"action":"record_start"}'

# Stop recording
curl -X POST http://localhost:4000/meetings/ABC1234567/controls \
  -H "Authorization: Bearer <hostToken>" \
  -H "Content-Type: application/json" \
  -d '{"action":"record_stop"}'
```

#### Get User Meetings

```bash
curl http://localhost:4000/meetings?page=1&limit=10 \
  -H "Authorization: Bearer <token>"
```

#### Delete Meeting (host only)

```bash
curl -X DELETE http://localhost:4000/meetings/ABC1234567 \
  -H "Authorization: Bearer <hostToken>"
```

---

## 🔌 WebSocket Signaling (Socket.IO)

The server includes Socket.IO for WebRTC signaling. Connect using the `peerJoinToken` from the join response:

```javascript
import io from "socket.io-client";

const socket = io("http://localhost:4000", {
  auth: {
    peerJoinToken: "<peerJoinToken>",
  },
});

// Send WebRTC offer
socket.emit("signal:offer", {
  targetSocketId: "target-socket-id", // Optional - broadcast if omitted
  offer: offerSDP,
  meta: {},
});

// Receive offer
socket.on("signal:offer", (data) => {
  const { from, offer, meta } = data;
  // Handle offer
});

// Send answer
socket.emit("signal:answer", {
  targetSocketId: "sender-socket-id",
  answer: answerSDP,
  meta: {},
});

// Send ICE candidate
socket.emit("signal:ice", {
  targetSocketId: "target-socket-id",
  candidate: iceCandidate,
  meta: {},
});
```

---

## 🧪 Testing

Run all tests (including meeting management):

```bash
npm test
```

Tests use in-memory MongoDB, so no external database is needed.

---

## 📝 Environment Variables

See `env.example` for all required variables. Key variables:

- `MONGO_URI` - MongoDB connection string
- `JWT_SECRET` - Secret for JWT authentication tokens
- `MEETING_JOIN_TOKEN_SECRET` - Secret for meeting join tokens
- `MEETING_ID_LENGTH` - Length of meeting IDs (default: 10)
- `MEETING_JOIN_TOKEN_EXPIRES_IN` - Join token expiration (default: 5m)

---

## 📋 API Endpoints

### Authentication

- `POST /auth/register` - Register new user
- `POST /auth/login` - Login user

### User Profile

- `GET /user/me` - Get current user profile
- `PUT /user/preferences` - Update preferences
- `PUT /user/profile` - Update profile

### Meetings

- `POST /meetings/create` - Create meeting (authenticated)
- `POST /meetings/:meetingId/join` - Join meeting
- `GET /meetings/:meetingId/participants` - Get participants
- `POST /meetings/:meetingId/controls` - Meeting controls
- `GET /meetings` - Get user's meetings
- `DELETE /meetings/:meetingId` - Delete meeting (host only)

---

## 🔒 Security

- Join tokens are short-lived (5 minutes by default)
- Meeting access verified via JWT or peer join tokens
- Host-only actions protected (end meeting, recording)
- Rate limiting recommended for production (see code comments)

---

## 🚀 Production Notes

- Configure proper CORS origins
- Use strong secrets for JWT and join tokens
- Implement rate limiting on meeting endpoints
- Configure TURN/STUN servers for WebRTC
- Monitor Socket.IO connections and message sizes
- Rotate join token secrets periodically

---

For complete authentication documentation, see [README_AUTH.md](./README_AUTH.md)
