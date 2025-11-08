"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteMeeting = exports.getMeetingStatus = exports.getUserMeetings = exports.meetingControls = exports.getParticipants = exports.joinMeeting = exports.createMeeting = void 0;
const express_validator_1 = require("express-validator");
const mongoose_1 = __importDefault(require("mongoose"));
const Meeting_1 = __importDefault(require("../models/Meeting"));
const meetingId_1 = require("../utils/meetingId");
const joinToken_1 = require("../utils/joinToken");
const jwt_1 = require("../utils/jwt");
/**
 * Create a new meeting
 * POST /meetings/create
 * Requires: Authenticated host
 */
const createMeeting = async (req, res) => {
    try {
        const errors = (0, express_validator_1.validationResult)(req);
        if (!errors.isEmpty()) {
            res.status(400).json({
                error: 'Validation failed',
                details: errors.array(),
            });
            return;
        }
        if (!req.user || !req.user.id) {
            res.status(401).json({
                error: 'Authentication required',
            });
            return;
        }
        const { title, isPublic = false } = req.body;
        // Generate unique meeting ID
        let meetingId = await (0, meetingId_1.generateMeetingId)();
        // ROOM SYNC FIX: Normalize meetingId to uppercase for consistency
        meetingId = meetingId.trim().toUpperCase();
        console.log(`[createMeeting] ROOM SYNC: Generated and normalized meetingId: "${meetingId}"`);
        // Create meeting with normalized ID
        const meeting = new Meeting_1.default({
            meetingId,
            title,
            host: new mongoose_1.default.Types.ObjectId(req.user.id),
            isPublic: isPublic === true,
            isActive: true,
            participants: [],
            logs: [],
        });
        // Fetch user's actual name from database
        let hostName = req.user.email.split('@')[0] || 'Host';
        try {
            const User = (await Promise.resolve().then(() => __importStar(require('../models/User')))).default;
            const user = await User.findById(req.user.id).select('name email');
            if (user && user.name) {
                hostName = user.name;
            }
        }
        catch (error) {
            console.warn('Could not fetch host name from database:', error);
        }
        // Add host as first participant
        const hostParticipant = meeting.addParticipant({
            user: new mongoose_1.default.Types.ObjectId(req.user.id),
            name: hostName, // Use actual username from database
            role: 'host',
            muted: false,
        });
        // Log creation
        meeting.addLog('meeting_created', req.user.id, {
            title,
            isPublic: meeting.isPublic,
        });
        await meeting.save();
        // Generate join token for host
        const joinToken = (0, joinToken_1.signJoinToken)({
            meetingId,
            userId: req.user.id,
            role: 'host',
        });
        // Generate peer join token for signaling
        const peerJoinToken = (0, joinToken_1.generatePeerJoinToken)(meetingId, req.user.id, 'host');
        res.status(201).json({
            meeting: {
                id: meeting._id.toString(),
                meetingId: meeting.meetingId,
                title: meeting.title,
                host: meeting.host.toString(),
                isActive: meeting.isActive,
                isPublic: meeting.isPublic,
                createdAt: meeting.createdAt,
            },
            joinToken,
            peerJoinToken,
        });
    }
    catch (error) {
        console.error('Create meeting error:', error);
        res.status(500).json({
            error: 'Failed to create meeting',
            message: error.message,
        });
    }
};
exports.createMeeting = createMeeting;
/**
 * Join a meeting
 * POST /meetings/:meetingId/join
 * Optional: Authentication (for named participants)
 * Optional: joinToken (for private meetings)
 */
const joinMeeting = async (req, res) => {
    try {
        const errors = (0, express_validator_1.validationResult)(req);
        if (!errors.isEmpty()) {
            res.status(400).json({
                error: 'Validation failed',
                details: errors.array(),
            });
            return;
        }
        let { meetingId } = req.params;
        const { joinToken, name } = req.body;
        // ROOM SYNC FIX: Normalize meetingId to uppercase consistently
        const originalMeetingId = meetingId;
        meetingId = meetingId?.trim().toUpperCase() || '';
        console.log(`[joinMeeting] ROOM SYNC: Normalized meetingId from "${originalMeetingId}" to "${meetingId}"`);
        // Validate meeting ID format
        if (!(0, meetingId_1.isValidMeetingId)(meetingId)) {
            res.status(400).json({
                error: 'Invalid meeting ID format',
            });
            return;
        }
        // Find meeting (should be stored in uppercase)
        const meeting = await Meeting_1.default.findOne({ meetingId });
        if (!meeting) {
            res.status(404).json({
                error: 'Meeting not found',
            });
            return;
        }
        // Check if meeting is active
        if (!meeting.isActive) {
            res.status(410).json({
                error: 'Meeting has ended',
            });
            return;
        }
        // Check access permissions
        if (!meeting.isPublic) {
            // Private meeting - require join token
            if (!joinToken) {
                res.status(403).json({
                    error: 'Join token required for private meetings',
                });
                return;
            }
            try {
                const decoded = (0, joinToken_1.verifyJoinToken)(joinToken);
                if (decoded.meetingId !== meetingId) {
                    res.status(403).json({
                        error: 'Invalid join token for this meeting',
                    });
                    return;
                }
            }
            catch (error) {
                res.status(401).json({
                    error: 'Invalid or expired join token',
                });
                return;
            }
        }
        // Try to authenticate user if token provided
        let authenticatedUserId = null;
        let authenticatedEmail = null;
        let authenticatedUserName = null;
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith('Bearer ')) {
            try {
                const token = authHeader.substring(7);
                const decoded = (0, jwt_1.verifyToken)(token);
                authenticatedUserId = decoded.sub;
                authenticatedEmail = decoded.email;
                // Fetch user's actual name from database
                try {
                    const User = (await Promise.resolve().then(() => __importStar(require('../models/User')))).default;
                    const user = await User.findById(authenticatedUserId).select('name email');
                    if (user && user.name) {
                        authenticatedUserName = user.name;
                    }
                }
                catch (error) {
                    console.warn('Could not fetch user name from database:', error);
                }
            }
            catch (error) {
                // Token invalid, continue as guest
            }
        }
        // Determine participant info
        let participantName = name;
        let userId = null;
        let role = 'guest';
        // If user is authenticated, use their info (prioritize actual username from database)
        if (authenticatedUserId) {
            userId = authenticatedUserId;
            // Use actual username from database, fallback to provided name, then email prefix
            participantName = authenticatedUserName || participantName || authenticatedEmail?.split('@')[0] || 'User';
            role = 'participant';
            // Check if user is the host
            if (meeting.host.toString() === authenticatedUserId) {
                role = 'host';
            }
        }
        else {
            // Guest participant
            if (!participantName) {
                res.status(400).json({
                    error: 'Name is required for guest participants',
                });
                return;
            }
            role = 'guest';
        }
        // Add or update participant
        const participant = meeting.addParticipant({
            user: userId ? new mongoose_1.default.Types.ObjectId(userId) : undefined,
            name: participantName,
            role,
            muted: false,
        });
        // Log join event
        meeting.addLog('participant_joined', userId || participantName, {
            name: participantName,
            role,
        });
        await meeting.save();
        // Generate peer join token for signaling
        const peerJoinToken = (0, joinToken_1.generatePeerJoinToken)(meetingId, userId, role);
        res.status(200).json({
            meeting: {
                meetingId: meeting.meetingId,
                title: meeting.title,
                isActive: meeting.isActive,
                isPublic: meeting.isPublic,
            },
            peerJoinToken,
            participant: {
                name: participant.name,
                role: participant.role,
                muted: participant.muted,
                joinedAt: participant.joinedAt,
            },
            // STUN/TURN servers stub (empty array for now)
            iceServers: [],
        });
    }
    catch (error) {
        console.error('Join meeting error:', error);
        res.status(500).json({
            error: 'Failed to join meeting',
            message: error.message,
        });
    }
};
exports.joinMeeting = joinMeeting;
/**
 * Get meeting participants
 * GET /meetings/:meetingId/participants
 * Requires: Meeting access (JWT or Peer token)
 */
const getParticipants = async (req, res) => {
    try {
        if (!req.meeting) {
            res.status(404).json({
                error: 'Meeting not found',
            });
            return;
        }
        // Return active participants (not left)
        const activeParticipants = req.meeting.participants
            .filter((p) => !p.leftAt)
            .map((p) => ({
            name: p.name,
            role: p.role,
            muted: p.muted,
            joinedAt: p.joinedAt,
        }));
        res.status(200).json({
            participants: activeParticipants,
        });
    }
    catch (error) {
        console.error('Get participants error:', error);
        res.status(500).json({
            error: 'Failed to get participants',
            message: error.message,
        });
    }
};
exports.getParticipants = getParticipants;
/**
 * Meeting controls (mute/unmute/end/record)
 * POST /meetings/:meetingId/controls
 * Requires: Meeting access with appropriate permissions
 */
const meetingControls = async (req, res) => {
    try {
        const errors = (0, express_validator_1.validationResult)(req);
        if (!errors.isEmpty()) {
            res.status(400).json({
                error: 'Validation failed',
                details: errors.array(),
            });
            return;
        }
        if (!req.meeting) {
            res.status(404).json({
                error: 'Meeting not found',
            });
            return;
        }
        const { action, targetParticipantId } = req.body;
        // Verify permissions based on action
        const isHost = (req.user && req.meeting.host.toString() === req.user.id) ||
            (req.participant && req.participant.role === 'host');
        // Actions that require host privileges
        if (['end', 'record_start', 'record_stop'].includes(action) && !isHost) {
            res.status(403).json({
                error: 'Only the meeting host can perform this action',
            });
            return;
        }
        // Handle different actions
        switch (action) {
            case 'mute':
            case 'unmute': {
                const muted = action === 'mute';
                const targetId = targetParticipantId;
                // Host can mute anyone, participant can only mute themselves
                if (targetId) {
                    if (!isHost) {
                        res.status(403).json({
                            error: 'Only the host can mute other participants',
                        });
                        return;
                    }
                    // Mute target participant
                    const updated = req.meeting.updateParticipant(targetId, { muted });
                    if (!updated) {
                        res.status(404).json({
                            error: 'Participant not found',
                        });
                        return;
                    }
                    req.meeting.addLog('participant_muted', isHost ? req.user?.id || 'host' : targetId, {
                        action,
                        targetId,
                        muted,
                    });
                }
                else {
                    // Mute self
                    if (!req.participant) {
                        res.status(403).json({
                            error: 'You are not a participant in this meeting',
                        });
                        return;
                    }
                    const selfId = req.participant.user || req.participant.name;
                    req.meeting.updateParticipant(selfId, { muted });
                    req.meeting.addLog('self_muted', selfId, { action, muted });
                }
                break;
            }
            case 'end': {
                if (!isHost) {
                    res.status(403).json({
                        error: 'Only the meeting host can end the meeting',
                    });
                    return;
                }
                req.meeting.endMeeting();
                req.meeting.addLog('meeting_ended_by_host', req.user?.id || 'host', {
                    endedAt: new Date(),
                });
                break;
            }
            case 'record_start':
            case 'record_stop': {
                if (!isHost) {
                    res.status(403).json({
                        error: 'Only the meeting host can control recording',
                    });
                    return;
                }
                // Check consent before starting recording
                if (action === 'record_start') {
                    const { canRecordMeeting } = await Promise.resolve().then(() => __importStar(require('../utils/consentUtils')));
                    const userId = req.user?.id ? new mongoose_1.default.Types.ObjectId(req.user.id) : undefined;
                    const { allowed, nonConsenting } = await canRecordMeeting(req.meeting.meetingId, userId);
                    if (!allowed) {
                        res.status(403).json({
                            error: 'Recording cannot be started: missing participant consents',
                            nonConsenting: nonConsenting.map((p) => ({ name: p.name, role: p.role })),
                        });
                        return;
                    }
                }
                // TODO: Implement recording state in meeting model if needed
                req.meeting.addLog('recording_' + (action === 'record_start' ? 'started' : 'stopped'), req.user?.id || 'host', {
                    action,
                });
                break;
            }
            default:
                res.status(400).json({
                    error: 'Invalid action',
                    allowedActions: ['mute', 'unmute', 'end', 'record_start', 'record_stop'],
                });
                return;
        }
        await req.meeting.save();
        res.status(200).json({
            ok: true,
            meeting: {
                meetingId: req.meeting.meetingId,
                isActive: req.meeting.isActive,
            },
        });
    }
    catch (error) {
        console.error('Meeting controls error:', error);
        res.status(500).json({
            error: 'Failed to execute control action',
            message: error.message,
        });
    }
};
exports.meetingControls = meetingControls;
/**
 * Get user's meetings (hosting or participating)
 * GET /meetings
 * Requires: Authentication
 */
const getUserMeetings = async (req, res) => {
    try {
        if (!req.user || !req.user.id) {
            res.status(401).json({
                error: 'Authentication required',
            });
            return;
        }
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const skip = (page - 1) * limit;
        // Find meetings where user is host or participant
        const meetings = await Meeting_1.default.find({
            $or: [
                { host: req.user.id },
                { 'participants.user': req.user.id },
            ],
        })
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .select('meetingId title host isPublic isActive createdAt updatedAt');
        const total = await Meeting_1.default.countDocuments({
            $or: [
                { host: req.user.id },
                { 'participants.user': req.user.id },
            ],
        });
        res.status(200).json({
            meetings,
            pagination: {
                page,
                limit,
                total,
                pages: Math.ceil(total / limit),
            },
        });
    }
    catch (error) {
        console.error('Get user meetings error:', error);
        res.status(500).json({
            error: 'Failed to get meetings',
            message: error.message,
        });
    }
};
exports.getUserMeetings = getUserMeetings;
/**
 * Get meeting status
 * GET /meetings/:meetingId/status
 * Returns runtime view of meeting state
 */
const getMeetingStatus = async (req, res) => {
    try {
        if (!req.meeting) {
            res.status(404).json({
                error: 'Meeting not found',
            });
            return;
        }
        const activeParticipants = req.meeting.participants.filter((p) => !p.leftAt);
        res.status(200).json({
            meetingId: req.meeting.meetingId,
            isActive: req.meeting.isActive,
            participantCount: activeParticipants.length,
            isPublic: req.meeting.isPublic,
            title: req.meeting.title,
        });
    }
    catch (error) {
        console.error('Get meeting status error:', error);
        res.status(500).json({
            error: 'Failed to get meeting status',
            message: error.message,
        });
    }
};
exports.getMeetingStatus = getMeetingStatus;
/**
 * Delete/End meeting (host only)
 * DELETE /meetings/:meetingId
 * Requires: Host authentication
 */
const deleteMeeting = async (req, res) => {
    try {
        if (!req.meeting) {
            res.status(404).json({
                error: 'Meeting not found',
            });
            return;
        }
        if (!req.user || req.meeting.host.toString() !== req.user.id) {
            res.status(403).json({
                error: 'Only the meeting host can delete the meeting',
            });
            return;
        }
        // End the meeting if active
        if (req.meeting.isActive) {
            req.meeting.endMeeting();
            await req.meeting.save();
        }
        // Optionally delete the meeting document
        // For now, we'll just mark it as ended
        // await Meeting.deleteOne({ _id: req.meeting._id });
        res.status(204).send();
    }
    catch (error) {
        console.error('Delete meeting error:', error);
        res.status(500).json({
            error: 'Failed to delete meeting',
            message: error.message,
        });
    }
};
exports.deleteMeeting = deleteMeeting;
