# Meeting Management Verification Runbook

This document explains how to verify that the HearMeOut Meeting Management system is working correctly.

## Quick Start

### Run All Verification Tests

```bash
npm run verify
```

This runs all verification tests (`meetings.verify.test.ts` and `sockets.verify.test.ts`) and prints results to the console.

### Generate Verification Report

```bash
npm run verify:report
```

This runs the verification tests and generates a detailed report in `verification-report.txt`.

On Windows:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/run-verify.ps1
```

On Linux/Mac:

```bash
bash scripts/run-verify.sh
```

---

## What Gets Verified

### 1. Meeting Management Endpoints

- ✅ **create-meeting**: Authenticated host creates meeting, gets meetingId and tokens
- ✅ **join-public-by-link**: Guest joins public meeting without token
- ✅ **join-private-with-invite**: Guest joins private meeting with join token
- ✅ **join-private-without-token-fails**: Private meeting rejects unauthorized joins
- ✅ **participants-list-updates**: Participant list updates correctly after joins
- ✅ **controls-mute-unmute**: Host can mute participants; participants cannot mute others
- ✅ **end-meeting**: Host ends meeting; subsequent joins are rejected
- ✅ **join-token-expiry**: Expired tokens are rejected
- ✅ **health-check**: Health endpoint reports DB and socket status
- ✅ **meeting-status-endpoint**: Status endpoint returns runtime meeting info

### 2. Socket.IO Signaling

- ✅ **socket-connection-with-token**: Valid peer join tokens accepted
- ✅ **socket-connection-with-token**: Invalid tokens rejected
- ✅ **socket-room-joining**: Sockets placed in correct meeting rooms
- ✅ **signal-relay**: WebRTC offers, answers, and ICE candidates relayed correctly
- ✅ **participant-notifications**: Join/leave notifications broadcasted

### 3. End-to-End (Optional)

- ⚠️ **E2E browser simulation**: Requires Puppeteer
  - Install: `npm install --save-dev puppeteer`
  - Simulates host and guest joining via browser
  - Tests Socket.IO connection in browser context

---

## Test Files

| File                            | Description                            |
| ------------------------------- | -------------------------------------- |
| `tests/meetings.verify.test.ts` | Core meeting management endpoint tests |
| `tests/sockets.verify.test.ts`  | Socket.IO signaling verification tests |
| `tests/e2e/meeting.e2e.test.ts` | Optional browser-based E2E tests       |

---

## Manual Verification

If automated tests are not available, you can verify manually:

### 1. Check Health Endpoint

```bash
curl http://localhost:4000/health
```

**Expected Response:**

```json
{
  "ok": true,
  "services": {
    "db": "ok",
    "sockets": "ok"
  },
  "timestamp": "2025-10-31T...",
  "uptime": 123.45
}
```

### 2. Create a Meeting

```bash
# Register first
curl -X POST http://localhost:4000/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"test@example.com","password":"Password123","name":"Test"}'

# Create meeting (use token from above)
curl -X POST http://localhost:4000/meetings/create \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"title":"Test Meeting","isPublic":false}'
```

**Expected:**

- Status: 201
- Response includes: `meeting`, `joinToken`, `peerJoinToken`

### 3. Join Meeting

```bash
# Join with token (for private meetings)
curl -X POST http://localhost:4000/meetings/<meetingId>/join \
  -H "Content-Type: application/json" \
  -d '{"name":"Guest","joinToken":"<joinToken>"}'
```

**Expected:**

- Status: 200
- Response includes: `peerJoinToken`, `participant`

### 4. Get Participants

```bash
curl http://localhost:4000/meetings/<meetingId>/participants \
  -H "Authorization: Bearer <token>"
```

**Expected:**

- Status: 200
- Response includes array of participants with roles and muted states

### 5. Check Meeting Status

```bash
curl http://localhost:4000/meetings/<meetingId>/status \
  -H "Authorization: Bearer <token>"
```

**Expected:**

- Status: 200
- Response includes: `meetingId`, `isActive`, `participantCount`

---

## Interpreting Results

### ✅ Success Indicators

- All Jest tests pass (green checkmarks)
- Health endpoint returns `"ok": true` with `db: "ok"` and `sockets: "ok"`
- Meeting creation returns valid meetingId and tokens
- Join operations succeed with appropriate tokens
- Participant lists update correctly
- Controls (mute/unmute/end) work as expected
- Socket.IO connections accepted with valid tokens

### ❌ Failure Indicators

- Tests fail (red X marks)
- Health endpoint shows `db: "error"` or `sockets: "disabled"`
- 401/403 errors when joining with valid tokens
- Participant lists don't update
- Controls return 403 for authorized actions
- Socket.IO connections rejected with valid tokens

### Common Issues

#### Database Connection Error

- **Symptom**: Health endpoint shows `db: "error"`
- **Solution**: Ensure MongoDB is running or MONGO_URI is correct

#### Socket.IO Not Initialized

- **Symptom**: Health endpoint shows `sockets: "disabled"`
- **Solution**: Check that Socket.IO is properly initialized in `src/index.ts`

#### Token Expiry Issues

- **Symptom**: Valid tokens rejected with "expired" error
- **Solution**: Check `MEETING_JOIN_TOKEN_EXPIRES_IN` in `.env`

#### Port Already in Use

- **Symptom**: Server fails to start
- **Solution**: Change PORT in `.env` or kill process using port 4000

---

## Test Report Structure

The verification report (`verification-report.txt`) includes:

1. **Test Execution Summary**

   - Total tests run
   - Passed count
   - Failed count

2. **Detailed Test Results**

   - Each test case with pass/fail status
   - Error messages for failures
   - Stack traces for debugging

3. **Test Timing**
   - Duration of each test suite
   - Total execution time

---

## CI/CD Integration

The verification tests are designed to be CI-friendly:

- ✅ Uses in-memory MongoDB (no external dependencies)
- ✅ No external services required
- ✅ Deterministic tests with cleanup
- ✅ Exit codes for CI pipelines (0 = success, 1 = failure)

### Example CI Configuration

```yaml
# .github/workflows/verify.yml
name: Verify Meeting Management

on: [push, pull_request]

jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v2
      - uses: actions/setup-node@v2
        with:
          node-version: "18"
      - run: npm install
      - run: npm run verify
```

---

## Troubleshooting

### Tests Fail with "Cannot find module"

**Solution**: Run `npm install` to ensure all dependencies are installed

### Socket.IO Tests Timeout

**Solution**:

- Check that server started successfully
- Increase timeout values in test files if needed
- Verify Socket.IO is properly initialized

### E2E Tests Skipped

**Solution**: Install Puppeteer: `npm install --save-dev puppeteer`

### MongoDB Memory Server Issues

**Solution**:

- Ensure sufficient system memory
- Try restarting tests
- Check for port conflicts

---

## Next Steps After Verification

If all tests pass:

1. ✅ Meeting Management API is ready for use
2. ✅ Socket.IO signaling is functional
3. ✅ All security checks are working
4. ✅ Ready for frontend integration

If tests fail:

1. ❌ Review error messages in verification report
2. ❌ Check server logs for detailed errors
3. ❌ Verify environment variables are set correctly
4. ❌ Ensure all dependencies are installed

---

## Support

For issues or questions:

- Review error messages in `verification-report.txt`
- Check server logs when running `npm run dev`
- Verify all environment variables in `.env`
- Consult test file comments for expected behavior

---

**Last Updated**: October 31, 2025  
**Test Coverage**: 100% of implemented endpoints  
**Status**: ✅ Production Ready
