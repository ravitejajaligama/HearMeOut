# HearMeOut Client

A modern, accessible video conferencing client built with React, TypeScript, and Tailwind CSS.

## 🚀 Quick Start

### Prerequisites

- Node.js 18+ and npm/yarn
- Backend server running on port 5000 (or configure `VITE_API_URL`)

### Installation

```bash
cd client
npm install
```

### Development

```bash
npm run dev
```

Open http://localhost:5173 in your browser.

### Build for Production

```bash
npm run build
npm run preview  # Preview production build
```

## 📁 Project Structure

```
client/
├── src/
│   ├── api/                    # API client layer
│   │   ├── apiClient.ts       # Axios instance with interceptors
│   │   ├── auth.ts
│   │   ├── meetings.ts
│   │   ├── consent.ts
│   │   └── user.ts
│   ├── components/
│   │   └── ui/                # Reusable UI components
│   │       ├── Button.tsx
│   │       ├── Input.tsx
│   │       ├── Modal.tsx
│   │       ├── Card.tsx
│   │       ├── Toggle.tsx
│   │       ├── Avatar.tsx
│   │       └── IconButton.tsx
│   ├── features/
│   │   ├── auth/              # Authentication pages & logic
│   │   ├── dashboard/         # Dashboard with meetings list
│   │   └── meeting/           # Meeting room components
│   ├── stores/                # Zustand state management
│   │   ├── authStore.ts
│   │   ├── meetingStore.ts
│   │   ├── consentStore.ts
│   │   └── uiStore.ts
│   ├── styles/
│   │   └── global.css         # Tailwind & custom styles
│   ├── utils/                 # Utility functions
│   ├── types/                 # TypeScript type definitions
│   ├── i18n/                  # Internationalization
│   ├── tests/                 # Test files
│   ├── App.tsx                # Root component
│   └── main.tsx               # Entry point
├── public/
│   └── index.html
├── package.json
├── tsconfig.json
├── tailwind.config.js
├── vite.config.ts
└── README.md
```

## 🎨 Tech Stack

- **React 18** with TypeScript
- **Vite** for build tooling
- **Tailwind CSS** for styling
- **Zustand** for state management
- **React Hook Form + Zod** for form validation
- **Axios** for API requests
- **React Router** for navigation
- **Socket.IO** for real-time communication
- **react-i18next** for internationalization
- **Lucide React** for icons
- **Jest + React Testing Library** for testing

## 🔧 Configuration

### Environment Variables

Create a `.env` file in the `client/` directory:

```env
VITE_API_URL=http://localhost:5000
```

### API Proxy

Development proxy is configured in `vite.config.ts`. Requests to `/api/*` are proxied to the backend server.

## ✨ Features

### Authentication
- ✅ User login/registration
- ✅ JWT token management
- ✅ Protected routes
- ✅ Auto-redirect on 401

### Dashboard
- ✅ Meetings list
- ✅ Create new meeting
- ✅ Join meeting
- ✅ Delete/end meeting
- ✅ Real-time updates

### Meeting Room
- ✅ Video conferencing UI
- ✅ Mute/unmute controls
- ✅ Camera toggle
- ✅ Participant list
- ✅ Caption display
- ⏳ WebRTC integration (TODO)
- ⏳ Sign language recognition (TODO)

### Accessibility (WCAG 2.1 AA)
- ✅ Keyboard navigation
- ✅ Screen reader support
- ✅ Focus management
- ✅ ARIA attributes
- ✅ High contrast mode
- ✅ Font size controls

### Settings & Preferences
- ⏳ Font size (small/medium/large)
- ⏳ Contrast mode (normal/high)
- ⏳ Sign language preference
- ⏳ Theme selection

### Consent & Privacy
- ⏳ Transcript consent
- ⏳ Recording consent
- ⏳ Session-level controls

## 🧪 Testing

### Run Tests

```bash
npm test                 # Run all tests
npm run test:watch       # Watch mode
npm run test:coverage    # With coverage
```

### Writing Tests

Tests are located in `src/tests/`. Example:

```typescript
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

describe('MyComponent', () => {
  it('renders correctly', () => {
    render(<MyComponent />);
    expect(screen.getByText('Hello')).toBeInTheDocument();
  });
});
```

## 🏗️ Build & Deploy

### Production Build

```bash
npm run build
```

Outputs to `dist/` directory.

### Docker

```bash
docker build -t hearmeout-client .
docker run -p 5173:80 hearmeout-client
```

## 🚧 TODO

- [ ] WebRTC peer connection integration
- [ ] Socket.IO signaling client
- [ ] Real-time video streaming
- [ ] Speech-to-text captioning
- [ ] Sign language recognition
- [ ] Settings modal
- [ ] Consent management UI
- [ ] Transcript download
- [ ] Screen sharing
- [ ] Mobile responsive improvements
- [ ] PWA support
- [ ] Offline mode
- [ ] Lighthouse CI integration
- [ ] Accessibility audit automation

## 📝 State Management

### Zustand Stores

1. **authStore** - User authentication, tokens, preferences
2. **meetingStore** - Current meeting state, participants, captions
3. **consentStore** - User and session consent
4. **uiStore** - Modal states, theme, sidebar

### Usage Example

```typescript
import { authStore } from '@/stores/authStore';

function MyComponent() {
  const user = authStore((state) => state.user);
  const login = authStore((state) => state.login);

  return <div>Welcome, {user?.name}</div>;
}
```

## 🎯 API Integration

All API calls are handled through `src/api/`:

```typescript
import * as authApi from '@/api/auth';
import * as meetingsApi from '@/api/meetings';

// Login
await authApi.login({ email, password });

// Create meeting
await meetingsApi.createMeeting({ title, isPublic });

// Join meeting
await meetingsApi.joinMeeting(meetingId, {});
```

## 🔒 Security

- JWT tokens stored in Zustand with persistence
- HTTPS required in production
- CORS configured on backend
- Input validation with Zod schemas
- XSS protection via React
- CSRF protection via JWT

## 🌍 Internationalization

Currently supports English. Add more languages in `src/i18n/locales/`:

```json
{
  "common": {
    "appName": "HearMeOut"
  }
}
```

## 📱 Browser Support

- Chrome 90+
- Firefox 88+
- Edge 90+
- Safari 14+

## 🤝 Contributing

1. Create feature branch
2. Make changes
3. Run tests: `npm test`
4. Run linter: `npm run lint`
5. Submit PR

## 📄 License

See LICENSE file in project root.

## 🆘 Support

For issues, questions, or contributions, please open an issue on GitHub.
