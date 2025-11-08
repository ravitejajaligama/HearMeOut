"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.initializeSignaling = void 0;
const socket_io_1 = require("socket.io");
const joinToken_1 = require("../utils/joinToken");
const Meeting_1 = __importDefault(require("../models/Meeting"));
const asr_1 = __importDefault(require("../services/asr"));
const slr_1 = __importDefault(require("../services/slr"));
const mongoose_1 = __importDefault(require("mongoose"));
const envOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
    : [];
const allowedOrigins = Array.from(new Set(['https://localhost:5173', ...envOrigins]));
/**
 * Initialize Socket.IO signaling server
 *
 * @param httpServer - HTTP server instance
 * @returns Configured Socket.IO server
 */
const initializeSignaling = (httpServer) => {
    const io = new socket_io_1.Server(httpServer, {
        cors: {
            origin: (origin, callback) => {
                if (!origin || allowedOrigins.includes(origin)) {
                    return callback(null, true);
                }
                return callback(new Error(`Origin ${origin} is not allowed by Socket.IO CORS`));
            },
            methods: ['GET', 'POST'],
            credentials: true,
        },
        // Security: Limit connection duration
        pingTimeout: 60000,
        pingInterval: 25000,
    });
    // Middleware to verify peer join token on connection
    io.use(async (socket, next) => {
        try {
            const token = socket.handshake.auth.peerJoinToken || socket.handshake.query.peerJoinToken;
            if (!token) {
                return next(new Error('Peer join token required'));
            }
            // Verify token
            const decoded = (0, joinToken_1.verifyJoinToken)(token);
            // ROOM SYNC FIX: Normalize meetingId from token
            let normalizedMeetingId = decoded.meetingId?.trim().toUpperCase() || '';
            // Find meeting with normalized ID
            const meeting = await Meeting_1.default.findOne({ meetingId: normalizedMeetingId });
            if (!meeting) {
                console.error(`[Socket] ROOM SYNC: Meeting not found for normalized ID: "${normalizedMeetingId}"`);
                return next(new Error('Meeting not found'));
            }
            if (!meeting.isActive) {
                return next(new Error('Meeting has ended'));
            }
            // Find actual participant from meeting to get their real name
            let participantName = decoded.role; // Fallback to role
            let participantRole = decoded.role;
            // Helper function to safely extract role type
            const getRole = (role) => {
                if (role === 'host' || role === 'participant' || role === 'guest') {
                    return role;
                }
                return null;
            };
            if (decoded.sub) {
                // Authenticated user - find by userId
                const meetingParticipant = meeting.participants.find((p) => p.user && p.user.toString() === decoded.sub && !p.leftAt);
                if (meetingParticipant) {
                    participantName = String(meetingParticipant.name);
                    const extractedRole = getRole(String(meetingParticipant.role));
                    if (extractedRole) {
                        participantRole = extractedRole;
                    }
                }
            }
            else {
                // Guest - find by role (get the most recent one)
                const meetingParticipant = meeting.participants
                    .filter((p) => p.role === decoded.role && !p.leftAt)
                    .sort((a, b) => b.joinedAt.getTime() - a.joinedAt.getTime())[0];
                if (meetingParticipant) {
                    participantName = String(meetingParticipant.name);
                    const extractedRole = getRole(String(meetingParticipant.role));
                    if (extractedRole) {
                        participantRole = extractedRole;
                    }
                }
            }
            // Attach normalized meeting info to socket with actual participant name
            socket.meetingId = normalizedMeetingId;
            socket.participant = {
                userId: decoded.sub || undefined,
                name: participantName, // Use actual name from meeting
                role: participantRole,
            };
            console.log(`[Socket] ROOM SYNC: Token verified, socket will join room: "meeting:${normalizedMeetingId}" with participant: ${participantName} (${participantRole})`);
            next();
        }
        catch (error) {
            console.error('Socket authentication error:', error);
            next(new Error('Invalid peer join token'));
        }
    });
    // Initialize ASR service with Socket.IO instance
    asr_1.default.initialize(io);
    // Store active socket connections per meeting for state management
    const meetingSockets = new Map();
    const participantNameRegistry = new Map();
    io.on('connection', (socket) => {
        let meetingId = socket.meetingId;
        const participant = socket.participant;
        // ROOM SYNC FIX: Normalize meetingId to uppercase consistently
        const originalMeetingId = meetingId;
        if (meetingId) {
            meetingId = meetingId.trim().toUpperCase();
            // Update socket.meetingId to normalized version
            socket.meetingId = meetingId;
        }
        console.log(`[Socket] ROOM SYNC: Socket connected: ${participant?.name} to meeting "${originalMeetingId}" -> normalized: "${meetingId}"`);
        // Join meeting room with normalized ID
        const roomName = `meeting:${meetingId}`;
        socket.join(roomName);
        console.log(`[Socket] ROOM SYNC: Socket ${socket.id} joined room: "${roomName}"`);
        // Track socket in meeting
        if (!meetingSockets.has(meetingId)) {
            meetingSockets.set(meetingId, new Set());
        }
        meetingSockets.get(meetingId).add(socket.id);
        if (!participantNameRegistry.has(meetingId)) {
            participantNameRegistry.set(meetingId, new Map());
        }
        const meetingNameRegistry = participantNameRegistry.get(meetingId);
        const sanitizedInitialName = typeof participant?.name === 'string' && participant.name.trim()
            ? participant.name.trim()
            : `Participant ${socket.id.slice(0, 6)}`;
        const initialRole = participant?.role || 'participant';
        meetingNameRegistry.set(socket.id, { name: sanitizedInitialName, role: initialRole });
        if (socket.participant) {
            socket.participant.name = sanitizedInitialName;
            socket.participant.role = initialRole;
        }
        // Helper function to get active participants list
        const getActiveParticipants = async () => {
            try {
                const meeting = await Meeting_1.default.findOne({ meetingId });
                if (!meeting)
                    return [];
                // Get active participants (not left)
                return meeting.participants
                    .filter((p) => !p.leftAt)
                    .map((p) => ({
                    socketId: socket.id, // This will be replaced with actual socket mapping
                    name: p.name,
                    role: p.role,
                    userId: p.user?.toString(),
                    isMuted: p.muted,
                    isVideoEnabled: true, // Default, will be updated from socket state
                }));
            }
            catch (error) {
                console.error('Error getting active participants:', error);
                return [];
            }
        };
        // Send meeting state to newly connected client
        const sendMeetingState = async () => {
            try {
                const participants = await getActiveParticipants();
                // Get all connected sockets in this meeting
                const socketsInRoom = await io.in(`meeting:${meetingId}`).fetchSockets();
                const socketMap = new Map();
                socketsInRoom.forEach((s) => {
                    socketMap.set(s.id, s);
                });
                // Map participants to their socket IDs
                // Use meeting participant data as source of truth, match to sockets by userId or name
                const participantsWithSockets = participants.map((p) => {
                    // Find socket by userId first (most reliable), then by name
                    const matchingSocket = Array.from(socketMap.values()).find((s) => {
                        const sParticipant = s.participant;
                        // Match by userId if both have it
                        if (p.userId && sParticipant?.userId) {
                            return p.userId === sParticipant.userId.toString();
                        }
                        // Match by name (exact match)
                        if (p.name && sParticipant?.name) {
                            return p.name === sParticipant.name;
                        }
                        return false;
                    });
                    // If we found a matching socket, update its participant name to match meeting data
                    // This ensures socket.participant always has the correct name from the meeting
                    if (matchingSocket && matchingSocket.participant) {
                        matchingSocket.participant.name = p.name;
                        matchingSocket.participant.role = p.role;
                    }
                    return {
                        ...p,
                        socketId: matchingSocket?.id || null,
                    };
                });
                const nameRegistry = participantNameRegistry.get(meetingId) || new Map();
                const participantsMapResult = new Map();
                participantsWithSockets.forEach((p) => {
                    if (!p.socketId) {
                        return;
                    }
                    const registryEntry = nameRegistry.get(p.socketId);
                    const finalName = registryEntry?.name || p.name;
                    const finalRole = registryEntry?.role || p.role;
                    participantsMapResult.set(p.socketId, {
                        ...p,
                        socketId: p.socketId,
                        peerId: p.socketId,
                        name: finalName,
                        username: finalName,
                        role: finalRole,
                    });
                });
                nameRegistry.forEach((entry, socketId) => {
                    if (!participantsMapResult.has(socketId)) {
                        participantsMapResult.set(socketId, {
                            socketId,
                            peerId: socketId,
                            name: entry.name,
                            username: entry.name,
                            role: entry.role,
                            isMuted: false,
                            isVideoEnabled: true,
                        });
                    }
                });
                const allParticipants = Array.from(participantsMapResult.values());
                console.log(`[Signaling] Sending initial meeting state to ${socket.id} with ${allParticipants.length} participants`);
                socket.emit('meeting-state', {
                    participants: allParticipants,
                    meetingId,
                });
            }
            catch (error) {
                console.error('Error sending meeting state:', error);
            }
        };
        // Send meeting state when client requests it
        socket.on('meeting-state:request', sendMeetingState);
        // Send initial meeting state to new connection
        sendMeetingState();
        socket.on('setName', async (payload) => {
            const rawName = payload?.name;
            const trimmedName = typeof rawName === 'string' ? rawName.trim() : '';
            if (!trimmedName) {
                socket.emit('error', { message: 'Name is required' });
                return;
            }
            const sanitizedName = trimmedName.slice(0, 100);
            const previousName = socket.participant?.name;
            const participantRole = socket.participant?.role || 'participant';
            if (!participantNameRegistry.has(meetingId)) {
                participantNameRegistry.set(meetingId, new Map());
            }
            const registry = participantNameRegistry.get(meetingId);
            registry.set(socket.id, { name: sanitizedName, role: participantRole });
            if (!socket.participant) {
                socket.participant = {
                    name: sanitizedName,
                    role: participantRole,
                };
            }
            else {
                socket.participant.name = sanitizedName;
            }
            console.log(`[Signaling] Participant ${socket.id} set display name to "${sanitizedName}"`);
            try {
                const meeting = await Meeting_1.default.findOne({ meetingId });
                if (meeting) {
                    const identifier = socket.participant?.userId ||
                        (participant?.userId ? participant.userId : undefined) ||
                        previousName ||
                        sanitizedName;
                    const updated = meeting.updateParticipant(identifier, {
                        name: sanitizedName,
                        role: participantRole,
                    });
                    if (!updated) {
                        meeting.addParticipant({
                            user: socket.participant?.userId ? new mongoose_1.default.Types.ObjectId(socket.participant.userId) : undefined,
                            name: sanitizedName,
                            role: participantRole,
                        });
                    }
                    await meeting.save();
                }
            }
            catch (error) {
                console.error(`[Signaling] Failed to persist updated name for ${socket.id}:`, error);
            }
            const broadcastPayload = {
                socketId: socket.id,
                peerId: socket.id,
                name: sanitizedName,
                role: participantRole,
                participant: {
                    name: sanitizedName,
                    role: participantRole,
                },
                updatedAt: new Date().toISOString(),
            };
            io.to(`meeting:${meetingId}`).emit('participant:nameUpdated', broadcastPayload);
        });
        // Signal: WebRTC offer
        // Relay offer to other participants in the meeting room
        socket.on('signal:offer', (data) => {
            // TODO: Validate offer size (SDP can be large but should have limits)
            // TODO: Rate-limit this event
            if (data.targetSocketId) {
                // Send to specific participant
                socket.to(data.targetSocketId).emit('signal:offer', {
                    from: socket.id,
                    offer: data.offer,
                    meta: data.meta,
                });
            }
            else {
                // Broadcast to all others in meeting
                socket.to(`meeting:${meetingId}`).emit('signal:offer', {
                    from: socket.id,
                    offer: data.offer,
                    meta: data.meta,
                });
            }
        });
        // Signal: WebRTC answer
        // Relay answer to the participant who sent the offer
        socket.on('signal:answer', (data) => {
            // TODO: Validate answer size
            // TODO: Rate-limit this event
            if (!data.targetSocketId) {
                socket.emit('error', { message: 'targetSocketId required for answer' });
                return;
            }
            socket.to(data.targetSocketId).emit('signal:answer', {
                from: socket.id,
                answer: data.answer,
                meta: data.meta,
            });
        });
        // Signal: ICE candidate
        // Relay ICE candidates for peer connection establishment
        socket.on('signal:ice', (data) => {
            // TODO: Validate candidate size
            // TODO: Rate-limit this event (ICE candidates come in bursts)
            if (!data.targetSocketId) {
                socket.emit('error', { message: 'targetSocketId required for ICE candidate' });
                return;
            }
            socket.to(data.targetSocketId).emit('signal:ice', {
                from: socket.id,
                candidate: data.candidate,
                meta: data.meta,
            });
        });
        // Participant joined notification
        socket.on('participant:joined', async () => {
            // Update meeting in database
            let actualParticipant = participant; // Default to socket participant
            try {
                const meeting = await Meeting_1.default.findOne({ meetingId });
                if (meeting) {
                    // Add or update participant
                    meeting.addParticipant({
                        user: participant?.userId ? new mongoose_1.default.Types.ObjectId(participant.userId) : undefined,
                        name: participant?.name || 'Guest',
                        role: participant?.role || 'guest',
                    });
                    await meeting.save();
                    // Get the actual participant from meeting to ensure we have the correct name
                    if (participant?.userId) {
                        const meetingParticipant = meeting.participants.find((p) => p.user && p.user.toString() === participant.userId && !p.leftAt);
                        if (meetingParticipant) {
                            actualParticipant = {
                                userId: participant.userId,
                                name: meetingParticipant.name,
                                role: meetingParticipant.role,
                            };
                        }
                    }
                    else {
                        // For guests, find by name or role
                        const meetingParticipant = meeting.participants
                            .filter((p) => !p.leftAt && (p.name === participant?.name || p.role === participant?.role))
                            .sort((a, b) => b.joinedAt.getTime() - a.joinedAt.getTime())[0];
                        if (meetingParticipant) {
                            actualParticipant = {
                                userId: undefined,
                                name: meetingParticipant.name,
                                role: meetingParticipant.role,
                            };
                        }
                    }
                }
            }
            catch (error) {
                console.error('Error updating meeting on participant join:', error);
            }
            // OPTIMIZED: Broadcast participant:joined with actual participant name from meeting
            // This notifies all existing participants about the new participant
            // CRITICAL FIX: Include peerId (socketId) and username in the event
            const participantJoinedData = {
                peerId: socket.id, // Add peerId for consistency
                socketId: socket.id,
                participant: actualParticipant,
                name: actualParticipant?.name || 'Guest', // Ensure name is always present
                username: actualParticipant?.name || 'Guest', // Add username alias for easier access
                role: actualParticipant?.role || 'participant',
            };
            // Broadcast to all other participants (not to self, as they already know they joined)
            socket.to(`meeting:${meetingId}`).emit('participant:joined', participantJoinedData);
            console.log(`[Signaling] Broadcasted participant:joined for ${actualParticipant?.name} (${socket.id}) to all other participants`);
            // Get updated participant list and broadcast meeting state to ALL participants (background, debounced)
            // This ensures everyone sees everyone else with correct names
            const sendUpdatedState = async () => {
                try {
                    const meeting = await Meeting_1.default.findOne({ meetingId });
                    if (!meeting)
                        return;
                    const activeParticipants = meeting.participants
                        .filter((p) => !p.leftAt)
                        .map((p) => ({
                        name: p.name,
                        role: p.role,
                        userId: p.user?.toString(),
                        isMuted: p.muted,
                        isVideoEnabled: true,
                    }));
                    // Get socket mappings for participants
                    const socketsInRoom = await io.in(`meeting:${meetingId}`).fetchSockets();
                    const socketMap = new Map();
                    socketsInRoom.forEach((s) => {
                        socketMap.set(s.id, s);
                    });
                    // Map participants to socket IDs
                    // Use meeting participant data as source of truth, match to sockets by userId or name
                    const participantsWithSockets = activeParticipants.map((p) => {
                        // Find socket by userId first (most reliable), then by name
                        const matchingSocket = Array.from(socketMap.values()).find((s) => {
                            const sParticipant = s.participant;
                            // Match by userId if both have it
                            if (p.userId && sParticipant?.userId) {
                                return p.userId === sParticipant.userId.toString();
                            }
                            // Match by name (exact match)
                            if (p.name && sParticipant?.name) {
                                return p.name === sParticipant.name;
                            }
                            return false;
                        });
                        // If we found a matching socket, update its participant name to match meeting data
                        // This ensures socket.participant always has the correct name from the meeting
                        if (matchingSocket && matchingSocket.participant) {
                            matchingSocket.participant.name = p.name;
                            matchingSocket.participant.role = p.role;
                        }
                        return {
                            ...p,
                            peerId: matchingSocket?.id || null, // Add peerId for consistency
                            socketId: matchingSocket?.id || null,
                            username: p.name, // Add username alias for easier access
                        };
                    }).filter((p) => p.socketId !== null); // Only include participants with active sockets
                    console.log(`[Signaling] Broadcasting meeting state with ${participantsWithSockets.length} active participants`);
                    // Broadcast updated state to ALL clients in the meeting (debounced via client-side handler)
                    // This ensures all participants see all other participants with correct names
                    console.log(`[Signaling] Broadcasting meeting state to all clients with ${participantsWithSockets.length} participants`);
                    io.to(`meeting:${meetingId}`).emit('meeting-state', {
                        participants: participantsWithSockets,
                        meetingId,
                    });
                }
                catch (error) {
                    console.error('Error sending updated meeting state:', error);
                }
            };
            // Send state update in background (non-blocking)
            sendUpdatedState().catch(err => {
                console.error('Error in sendUpdatedState:', err);
            });
            io.in(`meeting:${meetingId}`).emit('screen-share:state', {
                active: false,
                presenterId: socket.id,
                meetingId,
                timestamp: new Date().toISOString(),
            });
        });
        socket.on('screen-share:started', () => {
            console.log(`[Signaling] Screen share started by ${socket.id}`);
            io.in(`meeting:${meetingId}`).emit('screen-share:state', {
                active: true,
                presenterId: socket.id,
                meetingId,
                timestamp: new Date().toISOString(),
            });
        });
        socket.on('screen-share:stopped', () => {
            console.log(`[Signaling] Screen share stopped by ${socket.id}`);
            io.in(`meeting:${meetingId}`).emit('screen-share:state', {
                active: false,
                presenterId: socket.id,
                meetingId,
                timestamp: new Date().toISOString(),
            });
        });
        // Participant left notification
        socket.on('participant:left', async () => {
            // Update meeting in database
            try {
                const meeting = await Meeting_1.default.findOne({ meetingId });
                if (meeting && participant?.userId) {
                    meeting.removeParticipant(participant.userId);
                    await meeting.save();
                }
                else if (meeting && participant?.name) {
                    meeting.removeParticipant(participant.name);
                    await meeting.save();
                }
            }
            catch (error) {
                console.error('Error updating meeting on participant leave:', error);
            }
            // Remove socket from tracking
            meetingSockets.get(meetingId)?.delete(socket.id);
            const registry = participantNameRegistry.get(meetingId);
            if (registry) {
                registry.delete(socket.id);
                if (registry.size === 0) {
                    participantNameRegistry.delete(meetingId);
                }
            }
            // Get updated participant list and broadcast meeting state
            const sendUpdatedState = async () => {
                try {
                    const meeting = await Meeting_1.default.findOne({ meetingId });
                    if (!meeting)
                        return;
                    const activeParticipants = meeting.participants
                        .filter((p) => !p.leftAt)
                        .map((p) => ({
                        name: p.name,
                        role: p.role,
                        userId: p.user?.toString(),
                        isMuted: p.muted,
                        isVideoEnabled: true,
                    }));
                    // Get socket mappings for participants
                    const socketsInRoom = await io.in(`meeting:${meetingId}`).fetchSockets();
                    const socketMap = new Map();
                    socketsInRoom.forEach((s) => {
                        socketMap.set(s.id, s);
                    });
                    // Map participants to socket IDs
                    const participantsWithSockets = activeParticipants.map((p) => {
                        const matchingSocket = Array.from(socketMap.values()).find((s) => {
                            const sParticipant = s.participant;
                            return (sParticipant?.userId && p.userId === sParticipant.userId?.toString()) ||
                                (sParticipant?.name === p.name);
                        });
                        return {
                            ...p,
                            peerId: matchingSocket?.id || null, // Add peerId for consistency
                            socketId: matchingSocket?.id || null,
                            username: p.name, // Add username alias
                        };
                    }).filter((p) => p.socketId !== null); // Only include participants with active sockets
                    // Broadcast updated state to all participants
                    io.to(`meeting:${meetingId}`).emit('meeting-state', {
                        participants: participantsWithSockets,
                        meetingId,
                    });
                    console.log(`[Signaling] Participant left, broadcasting updated state with ${participantsWithSockets.length} active participants`);
                }
                catch (error) {
                    console.error('Error sending updated meeting state:', error);
                }
            };
            // Broadcast participant:left event first
            socket.to(`meeting:${meetingId}`).emit('participant:left', {
                socketId: socket.id,
                participant: participant,
            });
            // Then send updated state
            sendUpdatedState();
        });
        // Participant mute state change
        socket.on('participant:mute', (data) => {
            // Broadcast mute state to all participants in the meeting
            io.to(`meeting:${meetingId}`).emit('participant:mute', {
                isMuted: data.isMuted,
                socketId: socket.id,
            });
        });
        // Participant video state change
        socket.on('participant:video', (data) => {
            // Broadcast video state to all participants in the meeting
            io.to(`meeting:${meetingId}`).emit('participant:video', {
                isVideoEnabled: data.isVideoEnabled,
                socketId: socket.id,
            });
        });
        // Chat message
        socket.on('chat:message', (data) => {
            const now = new Date().toISOString();
            const trimmedMessage = typeof data.message === 'string' ? data.message.trim() : '';
            if (!trimmedMessage) {
                return;
            }
            const messageId = data.id || `${socket.id}-${Date.now()}`;
            const nameRegistry = participantNameRegistry.get(meetingId) || new Map();
            const senderRegistryEntry = nameRegistry.get(socket.id);
            const senderName = senderRegistryEntry?.name || socket.participant?.name || data.senderName || 'Participant';
            const senderId = data.senderId || socket.id;
            const timestamp = data.timestamp || now;
            const rawTarget = typeof data.targetSocketId === 'string' ? data.targetSocketId.trim() : '';
            const targetSocketId = rawTarget || (typeof data.recipientId === 'string' ? data.recipientId.trim() : '');
            const targetSocket = targetSocketId ? io.sockets.sockets.get(targetSocketId) : null;
            const targetNameCandidate = data.targetName || data.recipientName;
            if (targetSocketId) {
                if (!targetSocket || targetSocket.meetingId !== meetingId) {
                    socket.emit('chat:message', {
                        id: `${messageId}-system`,
                        message: targetNameCandidate
                            ? `Could not deliver private message. ${targetNameCandidate} is no longer available.`
                            : 'Could not deliver private message. Recipient is no longer available.',
                        senderName: 'System',
                        senderId: 'system',
                        timestamp: now,
                        type: 'system',
                    });
                    return;
                }
                const targetRegistry = nameRegistry.get(targetSocketId);
                const recipientName = targetRegistry?.name || targetSocket.participant?.name || targetNameCandidate || 'Participant';
                const privatePayload = {
                    id: messageId,
                    message: trimmedMessage,
                    senderName,
                    senderId,
                    timestamp,
                    isPrivate: true,
                    recipientId: targetSocketId,
                    recipientName,
                    targetSocketId,
                };
                socket.emit('chat:message', privatePayload);
                io.to(targetSocketId).emit('chat:message', privatePayload);
                return;
            }
            const publicPayload = {
                id: messageId,
                message: trimmedMessage,
                senderName,
                senderId,
                timestamp,
                isPrivate: false,
                recipientId: null,
                recipientName: null,
                targetSocketId: null,
            };
            // Broadcast to all in the meeting room (using io.to to include sender)
            io.to(`meeting:${meetingId}`).emit('chat:message', publicPayload);
        });
        // Caption/transcription
        socket.on('chat:caption', async (data) => {
            console.log(`[Server] Received caption from ${socket.id} in meeting ${meetingId}:`, {
                speakerId: data.speakerId,
                text: data.text,
                timestamp: data.timestamp,
                type: data.type,
            });
            // SERVER-SIDE VALIDATION: Validate caption data before processing
            if (!data || typeof data.text !== 'string' || !data.text.trim()) {
                console.warn(`[Server] Invalid caption data received from ${socket.id}, ignoring:`, {
                    hasData: !!data,
                    hasText: !!data?.text,
                    textType: typeof data?.text,
                    textValue: data?.text,
                });
                return;
            }
            // CRITICAL FIX: Replace 'local' speakerId with actual socket.id for remote participants
            // 'local' only makes sense on the sender's client, remote clients need the socket ID
            const actualSpeakerId = data.speakerId === 'local' ? socket.id : data.speakerId;
            // Ensure speakerId is valid
            if (!actualSpeakerId || typeof actualSpeakerId !== 'string') {
                console.warn(`[Server] Invalid speakerId for caption from ${socket.id}, using socket.id as fallback`);
                const fallbackSpeakerId = socket.id || 'unknown';
                if (!fallbackSpeakerId || fallbackSpeakerId === 'unknown') {
                    console.error(`[Server] Cannot broadcast caption: no valid speakerId`);
                    return;
                }
            }
            // Broadcast to all participants in the meeting
            const captionData = {
                speakerId: actualSpeakerId,
                text: data.text.trim(), // Trim whitespace
                confidence: typeof data.confidence === 'number' ? Math.max(0, Math.min(1, data.confidence)) : 0.85,
                timestamp: data.timestamp || new Date().toISOString(),
                type: (data.type === 'speech' || data.type === 'sign') ? data.type : 'speech',
            };
            console.log(`[Server] Broadcasting caption to meeting:${meetingId}`, {
                originalSpeakerId: data.speakerId,
                actualSpeakerId,
                text: captionData.text.substring(0, 50), // Log preview only
            });
            socket.to(`meeting:${meetingId}`).emit('chat:caption', captionData);
            console.log(`[Server] ✓ Caption broadcast sent`);
            // Store caption if recording is enabled and consent is given
            try {
                const meeting = await Meeting_1.default.findOne({ meetingId });
                if (meeting) {
                    // Check if recording is active (simplified check - in production, use a proper recording flag)
                    // For now, we'll check if there's a log entry indicating recording started
                    const recordingStarted = meeting.logs.some((log) => log.event === 'recording_started' && log.meta?.action === 'record_start');
                    const recordingStopped = meeting.logs.some((log) => log.event === 'recording_stopped' && log.meta?.action === 'record_stop');
                    const isRecording = recordingStarted && !recordingStopped;
                    if (isRecording) {
                        // Check participant consent for recording/transcription
                        const meetingParticipant = meeting.participants.find((p) => !p.leftAt && (participant?.userId ? p.user?.toString() === participant.userId?.toString() : p.name === participant?.name));
                        if (meetingParticipant) {
                            const hasConsent = meetingParticipant.consent?.recordingAllowed || meetingParticipant.consent?.transcriptAllowed;
                            if (hasConsent) {
                                // Store caption in meeting log (or could create a separate Caption model)
                                meeting.addLog('caption', meetingParticipant.user?.toString() || meetingParticipant.name || actualSpeakerId, {
                                    speakerId: actualSpeakerId,
                                    text: data.text,
                                    confidence: data.confidence,
                                    timestamp: data.timestamp || new Date().toISOString(),
                                    type: data.type || 'speech',
                                });
                                await meeting.save();
                                console.log(`[Server] ✓ Caption stored for meeting ${meetingId}`);
                            }
                            else {
                                console.log(`[Server] Caption not stored - participant consent not given`);
                            }
                        }
                    }
                }
            }
            catch (error) {
                console.error(`[Server] Error storing caption:`, error);
                // Don't block caption broadcast on storage error
            }
        });
        // ASR: Start audio streaming for speech recognition
        socket.on('asr:start', async () => {
            if (asr_1.default.isAvailable()) {
                await asr_1.default.startStream(socket.id, meetingId);
                console.log(`ASR started for ${socket.id} in meeting ${meetingId}`);
            }
            else {
                console.warn('ASR not available for', socket.id);
            }
        });
        // ASR: Stream audio data
        socket.on('asr:audio', async (data) => {
            if (asr_1.default.isAvailable()) {
                // Convert ArrayBuffer to Buffer if needed
                const audioBuffer = Buffer.isBuffer(data.audioData)
                    ? data.audioData
                    : Buffer.from(data.audioData);
                await asr_1.default.processAudio(socket.id, audioBuffer);
            }
        });
        // ASR: Stop audio streaming
        socket.on('asr:stop', () => {
            asr_1.default.endStream(socket.id);
            console.log(`ASR stopped for ${socket.id}`);
        });
        // ASR: Start remote audio streaming (for transcribing remote participants' audio)
        socket.on('asr:start-remote', async (data) => {
            if (asr_1.default.isAvailable() && data.peerId) {
                // Use peerId as the stream identifier for remote audio
                await asr_1.default.startStream(data.peerId, meetingId);
                console.log(`ASR started for remote stream ${data.peerId} in meeting ${meetingId}`);
            }
            else {
                console.warn('ASR not available for remote stream', data.peerId);
            }
        });
        // ASR: Stream remote audio data (from remote participant)
        socket.on('asr:remote-audio', async (data) => {
            if (asr_1.default.isAvailable() && data.peerId) {
                // Convert ArrayBuffer to Buffer if needed
                const audioBuffer = Buffer.isBuffer(data.audioData)
                    ? data.audioData
                    : Buffer.from(data.audioData);
                // Process audio using peerId as the stream identifier
                await asr_1.default.processAudio(data.peerId, audioBuffer);
            }
        });
        // ASR: Stop remote audio streaming
        socket.on('asr:stop-remote', (data) => {
            if (data.peerId) {
                asr_1.default.endStream(data.peerId);
                console.log(`ASR stopped for remote stream ${data.peerId}`);
            }
        });
        // SLR: Receive keypoint frames from client
        socket.on('slr:keypoints', async (data) => {
            console.log(`[Server] SLR keypoints received from ${socket.id}, frame count: ${data.frames?.length || 0}`);
            // SERVER-SIDE VALIDATION: Validate frames data
            if (!data || !data.frames || !Array.isArray(data.frames) || data.frames.length === 0) {
                console.warn(`[Server] Invalid SLR keypoints data from ${socket.id}, ignoring`);
                return;
            }
            // Process frames through ML service
            try {
                const result = await slr_1.default.recognize(data.frames);
                // SERVER-SIDE VALIDATION: Validate result before sending to client
                if (!result || typeof result.text !== 'string' || !result.text.trim()) {
                    console.warn(`[Server] Invalid SLR result for ${socket.id}, skipping emit:`, {
                        hasResult: !!result,
                        hasText: !!result?.text,
                        textType: typeof result?.text,
                        textValue: result?.text,
                    });
                    return;
                }
                // Ensure result has required fields
                const validResult = {
                    text: result.text.trim(),
                    confidence: typeof result.confidence === 'number' ? Math.max(0, Math.min(1, result.confidence)) : 0.85,
                    timestamp: result.timestamp || new Date().toISOString(),
                };
                console.log(`[Server] Broadcasting SLR result to ${socket.id}:`, {
                    text: validResult.text.substring(0, 50), // Log preview only
                    confidence: validResult.confidence,
                });
                // Send result back to client
                socket.emit('slr:result', validResult);
            }
            catch (error) {
                console.error(`[Server] SLR processing error for ${socket.id}:`, error);
                socket.emit('slr:error', { message: 'Recognition failed' });
            }
        });
        // SLR: Stop sign language recognition
        socket.on('slr:stop', () => {
            console.log(`SLR stopped for ${socket.id}`);
            slr_1.default.stopProcessing(socket.id);
        });
        // Error handler
        socket.on('error', (error) => {
            console.error(`Socket error for ${socket.id}:`, error);
            socket.emit('error', { message: error.message });
        });
        // Disconnect handler
        socket.on('disconnect', async (reason) => {
            console.log(`Socket disconnected: ${participant?.name} from meeting ${meetingId}, reason: ${reason}`);
            // Clean up ASR stream for this participant
            asr_1.default.endStream(socket.id);
            // Update meeting in database
            try {
                const meeting = await Meeting_1.default.findOne({ meetingId });
                if (meeting && participant?.userId) {
                    meeting.removeParticipant(participant.userId);
                    await meeting.save();
                }
                else if (meeting && participant?.name) {
                    meeting.removeParticipant(participant.name);
                    await meeting.save();
                }
            }
            catch (error) {
                console.error('Error updating meeting on disconnect:', error);
            }
            // Remove socket from tracking
            meetingSockets.get(meetingId)?.delete(socket.id);
            // Get updated participant list and broadcast meeting state
            const sendUpdatedState = async () => {
                try {
                    const meeting = await Meeting_1.default.findOne({ meetingId });
                    if (!meeting)
                        return;
                    const activeParticipants = meeting.participants
                        .filter((p) => !p.leftAt)
                        .map((p) => ({
                        name: p.name,
                        role: p.role,
                        userId: p.user?.toString(),
                        isMuted: p.muted,
                        isVideoEnabled: true,
                    }));
                    // Get socket mappings for participants
                    const socketsInRoom = await io.in(`meeting:${meetingId}`).fetchSockets();
                    const socketMap = new Map();
                    socketsInRoom.forEach((s) => {
                        socketMap.set(s.id, s);
                    });
                    // Map participants to socket IDs
                    const participantsWithSockets = activeParticipants.map((p) => {
                        const matchingSocket = Array.from(socketMap.values()).find((s) => {
                            const sParticipant = s.participant;
                            return (sParticipant?.userId && p.userId === sParticipant.userId?.toString()) ||
                                (sParticipant?.name === p.name);
                        });
                        return {
                            ...p,
                            peerId: matchingSocket?.id || null, // Add peerId for consistency
                            socketId: matchingSocket?.id || null,
                            username: p.name, // Add username alias
                        };
                    }).filter((p) => p.socketId !== null); // Only include participants with active sockets
                    // Broadcast updated state to all participants
                    io.to(`meeting:${meetingId}`).emit('meeting-state', {
                        participants: participantsWithSockets,
                        meetingId,
                    });
                }
                catch (error) {
                    console.error('Error sending updated meeting state:', error);
                }
            };
            sendUpdatedState();
            // Notify others in the meeting
            socket.to(`meeting:${meetingId}`).emit('participant:left', {
                socketId: socket.id,
                reason,
            });
            io.in(`meeting:${meetingId}`).emit('screen-share:state', {
                active: false,
                presenterId: socket.id,
                meetingId,
                timestamp: new Date().toISOString(),
            });
        });
    });
    return io;
};
exports.initializeSignaling = initializeSignaling;
/**
 * Production Recommendations:
 *
 * 1. Rate Limiting:
 *    - Use socket.io-rate-limit or implement custom rate limiting
 *    - Limit signal:offer, signal:answer, signal:ice events per socket
 *
 * 2. Message Size Validation:
 *    - SDP offers/answers should be < 10KB typically
 *    - ICE candidates should be < 1KB each
 *    - Implement max payload size validation
 *
 * 3. Connection Limits:
 *    - Limit concurrent connections per IP
 *    - Limit participants per meeting
 *    - Implement connection timeouts
 *
 * 4. Security:
 *    - Validate all incoming data structures
 *    - Sanitize string inputs
 *    - Implement IP-based blocking for abuse
 *
 * 5. Monitoring:
 *    - Log all signaling events
 *    - Monitor for suspicious patterns
 *    - Track connection durations and message counts
 *
 * Example rate limit implementation:
 *
 * import rateLimit from 'socket.io-rate-limit';
 *
 * const rateLimiter = rateLimit({
 *   windowMs: 60000, // 1 minute
 *   max: 100, // 100 events per window
 * });
 *
 * io.use(rateLimiter);
 */
exports.default = exports.initializeSignaling;
