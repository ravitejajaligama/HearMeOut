# HearMeOut

HearMeOut is an accessible video conferencing web app for deaf and hearing-impaired users. It adds live subtitles for speech and for common hand gestures to browser video calls.

## Features

- **Video calls:** peer-to-peer audio and video over WebRTC, with Socket.IO signaling
- **Speech subtitles:** the browser's Web Speech API, with optional Google Cloud Speech-to-Text on the server
- **Gesture subtitles:** hand gestures recognized in the browser with MediaPipe's pre-trained Gesture Recognizer
- **In-meeting tools:** screen sharing, chat, mute and camera controls
- **Accounts and privacy:** JWT sign-in, bcrypt password hashing, and per-user consent settings with an audit log

## Tech stack

| Part | Technology |
|---|---|
| Client | React, TypeScript, Vite, Tailwind CSS, Zustand |
| Server | Node.js, Express, TypeScript, Socket.IO |
| Database | MongoDB with Mongoose |
| Real-time media | WebRTC |
| Recognition | MediaPipe Tasks Vision, Web Speech API, Google Cloud Speech-to-Text (optional) |

## Project structure

```
client/      React app
server/      REST API and Socket.IO signaling server
ml_service/  Experimental sign-language service (see Limitations)
infra/       Docker Compose file
```

## Run it locally

You need Node.js 18 or later, MongoDB on port 27017, and OpenSSL.

**1. Create local HTTPS certificates.** Both the client and the server need them. Run this from the project root:

```bash
mkdir -p certs
openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout certs/localhost-key.pem -out certs/localhost.pem \
  -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
```

These files are ignored by Git. Never commit them.

**2. Start the server:**

```bash
cd server
npm install
cp env.example .env
npm run dev
```

Before starting it, replace the two placeholder secrets in `.env`. You can generate each one with `openssl rand -hex 32`.

**3. Start the client in a second terminal:**

```bash
cd client
npm install
npm run dev
```

**4. Open the app.** Visit <https://localhost:4000/health> and then <https://localhost:5173>, accepting the self-signed certificate warning on each.

Google Cloud Speech-to-Text is optional. To use it, set `GOOGLE_APPLICATION_CREDENTIALS` and `GOOGLE_CLOUD_PROJECT_ID` in `server/.env`.

## Tests

```bash
cd server
npm test
```

The tests use an in-memory MongoDB, so no database setup is needed.

## Limitations

- Gesture subtitles cover the fixed set of gestures in MediaPipe's pre-trained model. This is not full sign-language translation.
- `ml_service/` contains an experimental CNN-LSTM design. No trained model is included, and the app does not need it.
- Speech subtitles depend on browser support for the Web Speech API.

## More documentation

- [Server API](server/README.md)
- [Consent and privacy](server/CONSENT_README.md)
- [Client](client/README.md)
