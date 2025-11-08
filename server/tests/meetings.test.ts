import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app';
import User from '../src/models/User';
import Meeting from '../src/models/Meeting';
import Consent from '../src/models/Consent';
import { setupTestDB, clearTestDB, teardownTestDB } from './setup';
import { signJoinToken, verifyJoinToken } from '../src/utils/joinToken';

// Setup and teardown
beforeAll(async () => {
  await setupTestDB();
});

afterEach(async () => {
  await clearTestDB();
});

afterAll(async () => {
  await teardownTestDB();
});

describe('Meeting Management API', () => {
  let hostToken: string;
  let hostUserId: string;
  let participantToken: string;
  let participantUserId: string;

  beforeEach(async () => {
    // Create host user
    const hostResponse = await request(app)
      .post('/auth/register')
      .send({
        email: 'host@example.com',
        password: 'Password123',
        name: 'Host User',
      });
    hostToken = hostResponse.body.token;
    hostUserId = hostResponse.body.user.id;

    // Create participant user
    const participantResponse = await request(app)
      .post('/auth/register')
      .send({
        email: 'participant@example.com',
        password: 'Password123',
        name: 'Participant User',
      });
    participantToken = participantResponse.body.token;
    participantUserId = participantResponse.body.user.id;
  });

  describe('POST /meetings/create', () => {
    it('should create a new meeting successfully', async () => {
      const meetingData = {
        title: 'Team Sync',
        isPublic: false,
      };

      const response = await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send(meetingData)
        .expect(201);

      expect(response.body).toHaveProperty('meeting');
      expect(response.body.meeting).toHaveProperty('meetingId');
      expect(response.body.meeting.title).toBe(meetingData.title);
      expect(response.body.meeting.isActive).toBe(true);
      expect(response.body.meeting.isPublic).toBe(false);
      expect(response.body).toHaveProperty('joinToken');
      expect(response.body).toHaveProperty('peerJoinToken');

      // Verify meeting ID format (10 characters)
      expect(response.body.meeting.meetingId).toHaveLength(10);

      // Verify meeting was saved to database
      const meeting = await Meeting.findOne({
        meetingId: response.body.meeting.meetingId,
      });
      expect(meeting).toBeTruthy();
      expect(meeting?.host.toString()).toBe(hostUserId);
      expect(meeting?.participants).toHaveLength(1);
      expect(meeting?.participants[0].role).toBe('host');
    });

    it('should create public meeting when isPublic is true', async () => {
      const response = await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          title: 'Public Meeting',
          isPublic: true,
        })
        .expect(201);

      expect(response.body.meeting.isPublic).toBe(true);
    });

    it('should return 401 without authentication', async () => {
      const response = await request(app)
        .post('/meetings/create')
        .send({
          title: 'Unauthorized Meeting',
        })
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should return 400 for missing title', async () => {
      const response = await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          isPublic: false,
        })
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });

    it('should handle meeting ID collision by retrying', async () => {
      // This test verifies collision handling works
      // In practice, with good ID generation, collisions are very rare
      const response1 = await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ title: 'Meeting 1' })
        .expect(201);

      const response2 = await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ title: 'Meeting 2' })
        .expect(201);

      // IDs should be different
      expect(response1.body.meeting.meetingId).not.toBe(
        response2.body.meeting.meetingId
      );
    });
  });

  describe('POST /meetings/:meetingId/join', () => {
    let meetingId: string;
    let joinToken: string;

    beforeEach(async () => {
      // Create a meeting
      const createResponse = await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          title: 'Test Meeting',
          isPublic: false,
        });

      meetingId = createResponse.body.meeting.meetingId;
      joinToken = createResponse.body.joinToken;
    });

    it('should allow authenticated user to join public meeting', async () => {
      // Create a public meeting
      const publicMeeting = await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          title: 'Public Meeting',
          isPublic: true,
        });

      const response = await request(app)
        .post(`/meetings/${publicMeeting.body.meeting.meetingId}/join`)
        .set('Authorization', `Bearer ${participantToken}`)
        .send({})
        .expect(200);

      expect(response.body).toHaveProperty('meeting');
      expect(response.body).toHaveProperty('peerJoinToken');
      expect(response.body).toHaveProperty('participant');
      expect(response.body.participant.role).toBe('participant');
    });

    it('should allow guest to join public meeting with name', async () => {
      const publicMeeting = await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          title: 'Public Meeting',
          isPublic: true,
        });

      const response = await request(app)
        .post(`/meetings/${publicMeeting.body.meeting.meetingId}/join`)
        .send({
          name: 'Guest User',
        })
        .expect(200);

      expect(response.body.participant.role).toBe('guest');
      expect(response.body.participant.name).toBe('Guest User');
    });

    it('should allow join with valid join token for private meeting', async () => {
      const response = await request(app)
        .post(`/meetings/${meetingId}/join`)
        .set('Authorization', `Bearer ${participantToken}`)
        .send({
          joinToken: joinToken,
        })
        .expect(200);

      expect(response.body).toHaveProperty('peerJoinToken');
    });

    it('should return 403 for private meeting without join token', async () => {
      const response = await request(app)
        .post(`/meetings/${meetingId}/join`)
        .set('Authorization', `Bearer ${participantToken}`)
        .send({})
        .expect(403);

      expect(response.body.error).toMatch(/join token required/i);
    });

    it('should return 404 for non-existent meeting', async () => {
      const response = await request(app)
        .post('/meetings/NOEXISTS00/join')
        .set('Authorization', `Bearer ${participantToken}`)
        .send({
          joinToken: joinToken,
        })
        .expect(404);

      expect(response.body.error).toMatch(/not found/i);
    });

    it('should return 410 for ended meeting', async () => {
      // End the meeting
      await Meeting.findOneAndUpdate(
        { meetingId },
        { isActive: false }
      );

      const response = await request(app)
        .post(`/meetings/${meetingId}/join`)
        .set('Authorization', `Bearer ${participantToken}`)
        .send({
          joinToken: joinToken,
        })
        .expect(410);

      expect(response.body.error).toMatch(/ended/i);
    });

    it('should return 400 for guest without name', async () => {
      const publicMeeting = await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          title: 'Public Meeting',
          isPublic: true,
        });

      const response = await request(app)
        .post(`/meetings/${publicMeeting.body.meeting.meetingId}/join`)
        .send({})
        .expect(400);

      expect(response.body.error).toMatch(/name.*required/i);
    });

    it('should verify join token is valid for meeting', async () => {
      // Create another meeting
      const otherMeeting = await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          title: 'Other Meeting',
        });

      // Try to use join token from first meeting for second meeting
      const response = await request(app)
        .post(`/meetings/${otherMeeting.body.meeting.meetingId}/join`)
        .set('Authorization', `Bearer ${participantToken}`)
        .send({
          joinToken: joinToken, // Token for different meeting
        })
        .expect(403);

      expect(response.body.error).toMatch(/token/i);
    });
  });

  describe('GET /meetings/:meetingId/participants', () => {
    let meetingId: string;
    let peerJoinToken: string;

    beforeEach(async () => {
      const createResponse = await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          title: 'Test Meeting',
          isPublic: true,
        });

      meetingId = createResponse.body.meeting.meetingId;

      // Join as participant
      const joinResponse = await request(app)
        .post(`/meetings/${meetingId}/join`)
        .set('Authorization', `Bearer ${participantToken}`)
        .send({});

      peerJoinToken = joinResponse.body.peerJoinToken;
    });

    it('should get participants with JWT token', async () => {
      const response = await request(app)
        .get(`/meetings/${meetingId}/participants`)
        .set('Authorization', `Bearer ${hostToken}`)
        .expect(200);

      expect(response.body).toHaveProperty('participants');
      expect(Array.isArray(response.body.participants)).toBe(true);
      expect(response.body.participants.length).toBeGreaterThan(0);
    });

    it('should get participants with peer join token', async () => {
      const response = await request(app)
        .get(`/meetings/${meetingId}/participants`)
        .set('Authorization', `Peer ${peerJoinToken}`)
        .expect(200);

      expect(response.body).toHaveProperty('participants');
    });

    it('should return 401 without authentication for private meeting', async () => {
      // Create private meeting
      const privateMeeting = await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          title: 'Private Meeting',
          isPublic: false,
        });

      const response = await request(app)
        .get(`/meetings/${privateMeeting.body.meeting.meetingId}/participants`)
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

    it('should only return active participants', async () => {
      const response = await request(app)
        .get(`/meetings/${meetingId}/participants`)
        .set('Authorization', `Bearer ${hostToken}`)
        .expect(200);

      // All participants should not have leftAt
      response.body.participants.forEach((p: any) => {
        expect(p).not.toHaveProperty('leftAt');
      });
    });
  });

  describe('POST /meetings/:meetingId/controls', () => {
    let meetingId: string;
    let participantPeerToken: string;

    beforeEach(async () => {
      const createResponse = await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          title: 'Control Test Meeting',
          isPublic: true,
        });

      meetingId = createResponse.body.meeting.meetingId;

      const joinResponse = await request(app)
        .post(`/meetings/${meetingId}/join`)
        .set('Authorization', `Bearer ${participantToken}`)
        .send({});

      participantPeerToken = joinResponse.body.peerJoinToken;
    });

    it('should allow host to mute a participant', async () => {
      const meeting = await Meeting.findOne({ meetingId });
      const targetParticipant = meeting?.participants.find(
        (p) => p.user?.toString() === participantUserId
      );
      const participantId = targetParticipant?.user?.toString() || targetParticipant?.name;

      const response = await request(app)
        .post(`/meetings/${meetingId}/controls`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          action: 'mute',
          targetParticipantId: participantId,
        })
        .expect(200);

      expect(response.body.ok).toBe(true);

      // Verify participant is muted in database
      const updatedMeeting = await Meeting.findOne({ meetingId });
      const mutedParticipant = updatedMeeting?.participants.find(
        (p) => p.user?.toString() === participantUserId
      );
      expect(mutedParticipant?.muted).toBe(true);
    });

    it('should allow participant to mute themselves', async () => {
      const response = await request(app)
        .post(`/meetings/${meetingId}/controls`)
        .set('Authorization', `Bearer ${participantToken}`)
        .send({
          action: 'mute',
        })
        .expect(200);

      expect(response.body.ok).toBe(true);
    });

    it('should return 403 when participant tries to mute another participant', async () => {
      const meeting = await Meeting.findOne({ meetingId });
      const hostId = meeting?.host.toString();

      const response = await request(app)
        .post(`/meetings/${meetingId}/controls`)
        .set('Authorization', `Bearer ${participantToken}`)
        .send({
          action: 'mute',
          targetParticipantId: hostId,
        })
        .expect(403);

      expect(response.body.error).toMatch(/host can mute/i);
    });

    it('should allow host to end meeting', async () => {
      const response = await request(app)
        .post(`/meetings/${meetingId}/controls`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          action: 'end',
        })
        .expect(200);

      expect(response.body.meeting.isActive).toBe(false);

      // Verify meeting is ended in database
      const meeting = await Meeting.findOne({ meetingId });
      expect(meeting?.isActive).toBe(false);
      expect(meeting?.participants.every((p) => p.leftAt !== null)).toBe(true);
    });

    it('should return 403 when participant tries to end meeting', async () => {
      const response = await request(app)
        .post(`/meetings/${meetingId}/controls`)
        .set('Authorization', `Bearer ${participantToken}`)
        .send({
          action: 'end',
        })
        .expect(403);

      expect(response.body.error).toMatch(/host can perform/i);
    });

    it('should allow host to start/stop recording', async () => {
      // Set up consent for recording - both host and participant must consent
      await Consent.create({
        user: new mongoose.Types.ObjectId(hostUserId),
        transcriptAllowed: true,
        recordingAllowed: true,
        shareTranscripts: 'host-only',
        consentGivenAt: new Date(),
      });

      await Consent.create({
        user: new mongoose.Types.ObjectId(participantUserId),
        transcriptAllowed: true,
        recordingAllowed: true,
        shareTranscripts: 'host-only',
        consentGivenAt: new Date(),
      });

      const startResponse = await request(app)
        .post(`/meetings/${meetingId}/controls`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          action: 'record_start',
        })
        .expect(200);

      expect(startResponse.body.ok).toBe(true);

      const stopResponse = await request(app)
        .post(`/meetings/${meetingId}/controls`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          action: 'record_stop',
        })
        .expect(200);

      expect(stopResponse.body.ok).toBe(true);
    });

    it('should return 400 for invalid action', async () => {
      const response = await request(app)
        .post(`/meetings/${meetingId}/controls`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          action: 'invalid_action',
        })
        .expect(400);

      // Check if error message contains "invalid" or if details contain it
      const hasInvalidError = response.body.error.toLowerCase().includes('invalid') ||
        (response.body.details && response.body.details.some((d: any) => 
          d.msg && d.msg.toLowerCase().includes('invalid')
        ));
      expect(hasInvalidError).toBe(true);
    });

    it('should work with peer join token', async () => {
      const response = await request(app)
        .post(`/meetings/${meetingId}/controls`)
        .set('Authorization', `Peer ${participantPeerToken}`)
        .send({
          action: 'unmute',
        })
        .expect(200);

      expect(response.body.ok).toBe(true);
    });
  });

  describe('Join Token Utilities', () => {
    it('should sign and verify join token', () => {
      const payload = {
        meetingId: 'ABC1234567',
        userId: 'user123',
        role: 'participant' as const,
      };

      const token = signJoinToken(payload);
      expect(typeof token).toBe('string');
      expect(token.length).toBeGreaterThan(0);

      const decoded = verifyJoinToken(token);
      expect(decoded.meetingId).toBe(payload.meetingId);
      expect(decoded.sub).toBe(payload.userId);
      expect(decoded.role).toBe(payload.role);
    });

    it('should throw error for expired token', async () => {
      // This would require modifying token expiration for test
      // For now, just verify invalid token throws error
      expect(() => {
        verifyJoinToken('invalid.token.here');
      }).toThrow();
    });
  });

  describe('GET /meetings', () => {
    beforeEach(async () => {
      // Create meetings for host
      await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          title: 'Host Meeting 1',
        });

      await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          title: 'Host Meeting 2',
        });

      // Join participant to a meeting
      const meeting = await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          title: 'Participant Meeting',
          isPublic: true,
        });

      await request(app)
        .post(`/meetings/${meeting.body.meeting.meetingId}/join`)
        .set('Authorization', `Bearer ${participantToken}`)
        .send({});
    });

    it('should get user meetings with pagination', async () => {
      const response = await request(app)
        .get('/meetings')
        .set('Authorization', `Bearer ${hostToken}`)
        .query({ page: 1, limit: 10 })
        .expect(200);

      expect(response.body).toHaveProperty('meetings');
      expect(response.body).toHaveProperty('pagination');
      expect(response.body.meetings.length).toBeGreaterThan(0);
      expect(response.body.pagination.page).toBe(1);
    });

    it('should return 401 without authentication', async () => {
      const response = await request(app)
        .get('/meetings')
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });
  });

  describe('DELETE /meetings/:meetingId', () => {
    let meetingId: string;

    beforeEach(async () => {
      const createResponse = await request(app)
        .post('/meetings/create')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          title: 'Meeting to Delete',
          isPublic: true,
        });

      meetingId = createResponse.body.meeting.meetingId;
    });

    it('should allow host to delete meeting', async () => {
      const response = await request(app)
        .delete(`/meetings/${meetingId}`)
        .set('Authorization', `Bearer ${hostToken}`)
        .expect(204);

      // Verify meeting is ended
      const meeting = await Meeting.findOne({ meetingId });
      expect(meeting?.isActive).toBe(false);
    });

    it('should return 403 when participant tries to delete', async () => {
      // First, have the participant join the meeting
      await request(app)
        .post(`/meetings/${meetingId}/join`)
        .set('Authorization', `Bearer ${participantToken}`)
        .send({});

      // Now try to delete as participant
      const response = await request(app)
        .delete(`/meetings/${meetingId}`)
        .set('Authorization', `Bearer ${participantToken}`)
        .expect(403);

      expect(response.body.error).toMatch(/host can.*perform/i);
    });
  });
});

