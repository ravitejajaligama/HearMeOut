# Consent & Privacy Manager

This module provides comprehensive consent management and privacy controls for the HearMeOut platform. It ensures that transcripts and recordings are only created, accessed, or exported with explicit participant consent.

## Quick Start

### Grant Consent

**User-level consent (defaults for all meetings):**

```bash
curl -X PUT http://localhost:4000/consent/me \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "transcriptAllowed": true,
    "recordingAllowed": false,
    "shareTranscripts": "host-only",
    "consentSource": "settings"
  }'
```

**Session-level consent (for a specific meeting):**

```bash
curl -X POST http://localhost:4000/consent/meetings/<meetingId> \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "transcriptAllowed": true,
    "recordingAllowed": false,
    "consentSource": "join-modal"
  }'
```

**Guest session consent:**

```bash
curl -X POST http://localhost:4000/consent/meetings/<meetingId> \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Guest User",
    "transcriptAllowed": true,
    "recordingAllowed": true,
    "consentSource": "join-modal"
  }'
```

### Get Consent Status

```bash
curl http://localhost:4000/consent/me \
  -H "Authorization: Bearer <token>"
```

**With session consent for a meeting:**

```bash
curl "http://localhost:4000/consent/me?meetingId=<meetingId>" \
  -H "Authorization: Bearer <token>"
```

### Revoke Consent

```bash
curl -X POST http://localhost:4000/consent/revoke \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "scopes": ["transcript", "recording"],
    "reason": "User requested revocation"
  }'
```

### Access Transcript

```bash
curl -X POST http://localhost:4000/consent/meetings/<meetingId>/transcripts/<transcriptId>/access \
  -H "Authorization: Bearer <token>"
```

### Export Transcript

```bash
curl -X POST http://localhost:4000/consent/meetings/<meetingId>/transcripts/<transcriptId>/export \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "format": "txt"
  }'
```

### View Audit Log

```bash
curl http://localhost:4000/consent/audit \
  -H "Authorization: Bearer <token>"
```

**With filters:**

```bash
curl "http://localhost:4000/consent/audit?meetingId=<meetingId>&action=consent_granted&limit=50" \
  -H "Authorization: Bearer <token>"
```

**Export as CSV:**

```bash
curl "http://localhost:4000/consent/audit?format=csv" \
  -H "Authorization: Bearer <token>"
```

---

## Architecture

### Data Models

#### Consent Model

Stores user-level consent defaults:

- `transcriptAllowed`: boolean (default: false)
- `recordingAllowed`: boolean (default: false)
- `shareTranscripts`: enum ["none", "host-only", "organization", "public"] (default: "host-only")
- `consentGivenAt`: Date | null
- `consentSource`: string (e.g., "settings", "web-join-modal")

#### Session Consent (Embedded in Meeting Participants)

Stored per-participant in `Meeting.participants[].consent`:

- `transcriptAllowed`: boolean
- `recordingAllowed`: boolean
- `consentAt`: Date
- `consentSource`: string

**Important:** Session consent overrides user defaults for that specific meeting.

#### AuditLog Model

Immutable log of all consent-related actions:

- `actor`: User ID or guest name/email
- `actorIp`: Request IP (optional)
- `meetingId`: string (if applicable)
- `action`: string (e.g., "consent_granted", "consent_revoked", "recording_started", "transcript_exported")
- `target`: { type: string, id: string } (optional)
- `details`: object (free-form metadata)
- `ts`: Date

**Retention:** Configurable via `CONSENT_AUDIT_RETENTION_DAYS` (default: 365 days). If set to 0, logs are retained indefinitely.

---

## Integration Points

### Recording Pipeline

Before starting a recording, call:

```typescript
import { canRecordMeeting } from "./utils/consentUtils";

const { allowed, nonConsenting } = await canRecordMeeting(meetingId, actorId);

if (!allowed) {
  // Abort recording
  // Notify host about missing consents
  // Log the attempt
  return;
}

// Proceed with recording
```

**Integration in Meeting Controls:**
The consent check is already integrated in `POST /meetings/:meetingId/controls` when `action: "record_start"`. The endpoint will return 403 if any participant has not consented.

**TODO:** Integrate with actual recording service:

```typescript
// In your recording service:
if (!allowed) {
  await notifyHost(meetingId, {
    message: "Recording cannot start",
    nonConsenting: nonConsenting.map((p) => p.name),
  });
  return;
}

await startRecording(meetingId);
```

### Transcription Pipeline

Before creating or saving a transcript:

```typescript
import { canTranscribeMeeting } from "./utils/consentUtils";

const { allowed, nonConsenting } = await canTranscribeMeeting(
  meetingId,
  actorId
);

if (!allowed) {
  // Block transcription creation
  // Log the attempt
  return;
}

// Proceed with transcription
```

**TODO:** Integrate with actual transcription service:

```typescript
// In your transcription service:
const consentCheck = await canTranscribeMeeting(meetingId, userId);

if (!consentCheck.allowed) {
  await logTranscriptionDenied(meetingId, consentCheck.nonConsenting);
  return;
}

await createTranscript(meetingId, audioData);
```

### Stopping/Deleting Recordings on Revocation

When a user revokes consent globally:

```typescript
// In POST /consent/revoke handler (consentController.ts)
// TODO: Integrate with recording pipeline
// 1. Stop any active recordings for this user
// 2. Flag existing recordings for review/deletion (manual process)
// 3. Notify meeting hosts about consent revocation

await stopActiveRecordingsForUser(userId);
await flagRecordingsForReview(userId);
await notifyAffectedMeetings(userId);
```

---

## Consent Hierarchy

1. **Session Consent** (highest priority)

   - Explicit consent given for a specific meeting
   - Overrides user defaults for that meeting only
   - Stored in `Meeting.participants[].consent`

2. **User Defaults** (fallback)

   - User's default preferences for all meetings
   - Stored in `Consent` model
   - Applied when no session consent exists

3. **Deny by Default**
   - If no consent exists at any level, access is denied

---

## Security & Privacy Notes

### Do Not Allow Forced Consent

- All consent must be explicit and recorded
- No endpoint forces consent
- Consent can only be granted by the user/participant themselves

### Consent Revocation

- When consent is revoked globally, future operations are blocked immediately
- **Existing transcripts/recordings are NOT automatically deleted**
- Deletion requires a separate admin/manual process
- Revocation is logged in audit log with a flag for review

### Audit Log Immutability

- Audit logs are append-only (immutable)
- Only admins can export audit logs
- Logs cannot be modified or deleted (except by TTL if configured)

### Signed Download Links

- Transcript export links should be signed and short-lived (TODO: implement in export endpoint)
- Links should expire after a reasonable time (e.g., 1 hour)
- Only accessible after consent checks pass

---

## Testing

Run consent-specific tests:

```bash
npm run test:consent
```

Run all tests:

```bash
npm test
```

Test coverage includes:

- ✅ User consent defaults management
- ✅ Session consent on meeting join
- ✅ Recording consent enforcement
- ✅ Transcription consent enforcement
- ✅ Transcript access controls
- ✅ Consent revocation
- ✅ Audit log queries and CSV export

---

## Environment Variables

Add to `.env`:

```bash
# Consent & Privacy Manager Configuration
CONSENT_AUDIT_RETENTION_DAYS=365  # 0 = retain indefinitely
```

---

## API Endpoints

| Method | Endpoint                                                | Auth     | Description                                                        |
| ------ | ------------------------------------------------------- | -------- | ------------------------------------------------------------------ |
| GET    | `/consent/me`                                           | Yes      | Get user consent defaults (and session consent if meetingId query) |
| PUT    | `/consent/me`                                           | Yes      | Update user consent defaults                                       |
| POST   | `/meetings/:meetingId/consent`                          | Optional | Set session-level consent                                          |
| POST   | `/consent/revoke`                                       | Yes      | Globally revoke consent                                            |
| GET    | `/consent/audit`                                        | Yes      | Get audit log (admin)                                              |
| POST   | `/meetings/:meetingId/transcripts/:transcriptId/access` | Yes      | Access transcript (consent checked)                                |
| POST   | `/meetings/:meetingId/transcripts/:transcriptId/export` | Yes      | Export transcript (consent checked)                                |

---

## Compliance

### GDPR / Privacy Compliance

- ✅ Explicit consent required
- ✅ Consent can be revoked at any time
- ✅ All consent changes are audited
- ✅ Audit logs are immutable
- ✅ Export functionality for compliance reviews

### Retention Policy

- Audit logs: Configurable retention (default: 365 days)
- Consent records: Retained until user account deletion
- Session consents: Retained with meeting record

### Export for Compliance

- Audit logs can be exported as CSV
- Filter by date range, meeting, actor, action
- Includes all metadata for compliance reviews

---

## Troubleshooting

### Recording Denied

**Error:** "Recording cannot be started: missing participant consents"

**Solution:**

1. Check participant consents: `GET /consent/me?meetingId=<meetingId>`
2. Have participants grant consent: `POST /meetings/<meetingId>/consent`
3. Check audit log for details: `GET /consent/audit?meetingId=<meetingId>`

### Transcript Access Denied

**Error:** "Access denied: Insufficient permissions"

**Solution:**

1. Verify user is participant or host
2. Check participant's `shareTranscripts` setting
3. Verify transcript exists for the meeting
4. Check audit log for access attempts

### Audit Log Empty

**Possible causes:**

1. TTL index expired logs (if `CONSENT_AUDIT_RETENTION_DAYS` is set)
2. No consent actions have occurred
3. Database connection issue

**Solution:**

1. Check `CONSENT_AUDIT_RETENTION_DAYS` setting
2. Verify database connection
3. Check if audit logs are being created (add test action)

---

## Future Enhancements

- [ ] Organization-level consent policies
- [ ] Consent templates for different meeting types
- [ ] Automated deletion of media after consent revocation (with grace period)
- [ ] Signed short-lived download URLs for transcript exports
- [ ] Consent expiry/renewal notifications
- [ ] Integration with actual recording/transcription services
- [ ] Admin role middleware for audit log access
- [ ] Consent analytics dashboard

---

**Last Updated:** 2025-10-31  
**Status:** ✅ Production Ready (pending recording/transcription service integration)
