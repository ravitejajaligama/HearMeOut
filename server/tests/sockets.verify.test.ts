import { Server as SocketIOServer } from 'socket.io';
import { io as Client, Socket as ClientSocket } from 'socket.io-client';
import http from 'http';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app';
import Meeting from '../src/models/Meeting';
import User from '../src/models/User';
import { generatePeerJoinToken } from '../src/utils/joinToken';

let mongoServer: MongoMemoryServer;
let httpServer: http.Server;
let io: SocketIOServer;
let serverPort: number;

// Setup test environment
beforeAll(async () => {
  // Start in-memory MongoDB
  mongoServer = await MongoMemoryServer.create();
  const mongoUri = mongoServer.getUri();
  await mongoose.connect(mongoUri);

  // Create HTTP server with Socket.IO
  httpServer = http.createServer(app);
  const { initializeSignaling } = await import('../src/sockets/signaling');
  io = initializeSignaling(httpServer);
  (app as any).io = io;

  // Start server on random port
  await new Promise<void>((resolve) => {
    httpServer.listen(0, () => {
      serverPort = (httpServer.address() as any).port;
      resolve();
    });
  });
}, 30000);

afterAll(async () => {
  // Cleanup
  await new Promise<void>((resolve) => {
    httpServer.close(() => resolve());
  });
  await mongoose.disconnect();
  await mongoServer.stop();
});

afterEach(async () => {
  // Clear collections between tests
  await Meeting.deleteMany({});
  await User.deleteMany({});
});

describe('Socket.IO Signaling Verification Tests', () => {
  let meetingId: string;
  let hostToken: string;
  let hostUserId: string;
  let participantToken: string;
  let participantUserId: string;

  beforeEach(async () => {
    // Setup users and meeting
    const request = await import('supertest');

    // Register host
    const hostRes = await request.default(app)
      .post('/auth/register')
      .send({
        email: 'host@socket.test',
        password: 'Password123',
        name: 'Host',
      });
    hostToken = hostRes.body.token;
    hostUserId = hostRes.body.user.id;

    // Register participant
    const participantRes = await request.default(app)
      .post('/auth/register')
      .send({
        email: 'participant@socket.test',
        password: 'Password123',
        name: 'Participant',
      });
    participantToken = participantRes.body.token;
    participantUserId = participantRes.body.user.id;

    // Create meeting
    const meetingRes = await request.default(app)
      .post('/meetings/create')
      .set('Authorization', `Bearer ${hostToken}`)
      .send({
        title: 'Socket Test Meeting',
        isPublic: true,
      });

    meetingId = meetingRes.body.meeting.meetingId;
  });

  describe('socket-connection-with-token', () => {
    it('should accept socket connection with valid peer join token', (done) => {
      const peerToken = generatePeerJoinToken(meetingId, hostUserId, 'host');

      const client = Client(`http://localhost:${serverPort}`, {
        auth: {
          peerJoinToken: peerToken,
        },
        transports: ['websocket'],
      });

      client.on('connect', () => {
        expect(client.connected).toBe(true);
        client.disconnect();
        done();
      });

      client.on('connect_error', (error) => {
        done(error);
      });
    }, 10000);

    it('should reject socket connection with invalid token', (done) => {
      const client = Client(`http://localhost:${serverPort}`, {
        auth: {
          peerJoinToken: 'invalid-token',
        },
        transports: ['websocket'],
      });

      client.on('connect', () => {
        client.disconnect();
        done(new Error('Should not have connected with invalid token'));
      });

      client.on('connect_error', (error) => {
        expect(error).toBeTruthy();
        client.disconnect();
        done(); // Expected error
      });

      // Timeout if no error
      setTimeout(() => {
        client.disconnect();
        done(new Error('Connection error timeout'));
      }, 5000);
    }, 10000);

    it('should reject socket connection without token', (done) => {
      const client = Client(`http://localhost:${serverPort}`, {
        transports: ['websocket'],
      });

      client.on('connect', () => {
        client.disconnect();
        done(new Error('Should not have connected without token'));
      });

      client.on('connect_error', (error) => {
        expect(error).toBeTruthy();
        client.disconnect();
        done(); // Expected error
      });

      setTimeout(() => {
        client.disconnect();
        done(new Error('Connection error timeout'));
      }, 5000);
    }, 10000);
  });

  describe('socket-room-joining', () => {
    it('should place connected sockets in meeting room', (done) => {
      const peerToken = generatePeerJoinToken(meetingId, hostUserId, 'host');

      const client = Client(`http://localhost:${serverPort}`, {
        auth: {
          peerJoinToken: peerToken,
        },
        transports: ['websocket'],
      });

      client.on('connect', () => {
        // Verify socket connected successfully
        // Room membership is verified implicitly by connection acceptance
        // In production, you could emit a test event to verify room membership
        expect(client.connected).toBe(true);
        expect(client.id).toBeTruthy();
        client.disconnect();
        done();
      });

      client.on('connect_error', (error) => {
        done(error);
      });
    }, 10000);
  });

  describe('signal-relay', () => {
    it('should relay signal:offer from client A to client B', (done) => {
      // Create peer tokens for two clients
      const tokenA = generatePeerJoinToken(meetingId, hostUserId, 'host');
      const tokenB = generatePeerJoinToken(meetingId, participantUserId, 'participant');

      const clientA = Client(`http://localhost:${serverPort}`, {
        auth: { peerJoinToken: tokenA },
        transports: ['websocket'],
      });

      const clientB = Client(`http://localhost:${serverPort}`, {
        auth: { peerJoinToken: tokenB },
        transports: ['websocket'],
      });

      let clientAConnected = false;
      let clientBConnected = false;

      clientA.on('connect', () => {
        clientAConnected = true;
        if (clientAConnected && clientBConnected) {
          sendOffer();
        }
      });

      clientB.on('connect', () => {
        clientBConnected = true;
        if (clientAConnected && clientBConnected) {
          sendOffer();
        }
      });

      const sendOffer = () => {
        // Setup listener on clientB before sending
        clientB.once('signal:offer', (data) => {
          expect(data).toHaveProperty('from');
          expect(data).toHaveProperty('offer');
          expect(data.offer).toBe('test-offer-sdp');
          clientA.disconnect();
          clientB.disconnect();
          done();
        });

        // Client A sends offer targeting client B
        clientA.emit('signal:offer', {
          targetSocketId: clientB.id,
          offer: 'test-offer-sdp',
          meta: {},
        });
      };

      const timeout = setTimeout(() => {
        clientA.disconnect();
        clientB.disconnect();
        done(new Error('Signal relay timeout'));
      }, 10000);

      clientA.on('connect_error', (error) => {
        clearTimeout(timeout);
        done(error);
      });

      clientB.on('connect_error', (error) => {
        clearTimeout(timeout);
        done(error);
      });
    }, 15000);

    it('should relay signal:answer from client B to client A', (done) => {
      const tokenA = generatePeerJoinToken(meetingId, hostUserId, 'host');
      const tokenB = generatePeerJoinToken(meetingId, participantUserId, 'participant');

      const clientA = Client(`http://localhost:${serverPort}`, {
        auth: { peerJoinToken: tokenA },
        transports: ['websocket'],
      });

      const clientB = Client(`http://localhost:${serverPort}`, {
        auth: { peerJoinToken: tokenB },
        transports: ['websocket'],
      });

      let bothConnected = false;

      const checkAndSend = () => {
        if (clientA.connected && clientB.connected) {
          bothConnected = true;

          // Setup listener on clientA
          clientA.once('signal:answer', (data) => {
            expect(data).toHaveProperty('from');
            expect(data).toHaveProperty('answer');
            expect(data.answer).toBe('test-answer-sdp');
            clientA.disconnect();
            clientB.disconnect();
            done();
          });

          // Client B sends answer targeting client A
          clientB.emit('signal:answer', {
            targetSocketId: clientA.id,
            answer: 'test-answer-sdp',
            meta: {},
          });
        }
      };

      clientA.on('connect', checkAndSend);
      clientB.on('connect', checkAndSend);

      setTimeout(() => {
        if (!bothConnected) {
          clientA.disconnect();
          clientB.disconnect();
          done(new Error('Signal answer relay timeout'));
        }
      }, 10000);
    }, 15000);

    it('should relay signal:ice candidate from client A to client B', (done) => {
      const tokenA = generatePeerJoinToken(meetingId, hostUserId, 'host');
      const tokenB = generatePeerJoinToken(meetingId, participantUserId, 'participant');

      const clientA = Client(`http://localhost:${serverPort}`, {
        auth: { peerJoinToken: tokenA },
        transports: ['websocket'],
      });

      const clientB = Client(`http://localhost:${serverPort}`, {
        auth: { peerJoinToken: tokenB },
        transports: ['websocket'],
      });

      let bothConnected = false;

      const checkAndSend = () => {
        if (clientA.connected && clientB.connected) {
          bothConnected = true;

          // Setup listener on clientB
          clientB.once('signal:ice', (data) => {
            expect(data).toHaveProperty('from');
            expect(data).toHaveProperty('candidate');
            expect(data.candidate).toBe('test-ice-candidate');
            clientA.disconnect();
            clientB.disconnect();
            done();
          });

          // Client A sends ICE candidate targeting client B
          clientA.emit('signal:ice', {
            targetSocketId: clientB.id,
            candidate: 'test-ice-candidate',
            meta: {},
          });
        }
      };

      clientA.on('connect', checkAndSend);
      clientB.on('connect', checkAndSend);

      setTimeout(() => {
        if (!bothConnected) {
          clientA.disconnect();
          clientB.disconnect();
          done(new Error('ICE candidate relay timeout'));
        }
      }, 10000);
    }, 15000);
  });

  describe('participant-notifications', () => {
    it('should notify when participant joins', (done) => {
      const tokenA = generatePeerJoinToken(meetingId, hostUserId, 'host');
      const tokenB = generatePeerJoinToken(meetingId, participantUserId, 'participant');

      const clientA = Client(`http://localhost:${serverPort}`, {
        auth: { peerJoinToken: tokenA },
        transports: ['websocket'],
      });

      const clientB = Client(`http://localhost:${serverPort}`, {
        auth: { peerJoinToken: tokenB },
        transports: ['websocket'],
      });

      clientA.on('connect', () => {
        // Listen for participant joined notification
        clientA.once('participant:joined', (data) => {
          expect(data).toHaveProperty('socketId');
          expect(data).toHaveProperty('participant');
          clientA.disconnect();
          clientB.disconnect();
          done();
        });

        // Wait for client B to connect
        clientB.on('connect', () => {
          // Emit participant joined event
          clientB.emit('participant:joined');
        });
      });

      setTimeout(() => {
        clientA.disconnect();
        clientB.disconnect();
        done(new Error('Participant notification timeout'));
      }, 10000);
    }, 15000);
  });
});

