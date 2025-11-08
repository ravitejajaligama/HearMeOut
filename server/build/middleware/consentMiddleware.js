"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.consentMiddleware = consentMiddleware;
const mongoose_1 = __importDefault(require("mongoose"));
const consentUtils_1 = require("../utils/consentUtils");
const AuditLog_1 = __importDefault(require("../models/AuditLog"));
const Meeting_1 = __importDefault(require("../models/Meeting"));
/**
 * Consent middleware to enforce consent checks
 * @param partRequired - 'create' for recording/transcription creation, 'access' for accessing transcripts
 */
function consentMiddleware(partRequired = 'create') {
    return async (req, res, next) => {
        try {
            const meetingId = req.params.meetingId;
            const userId = req.user?.id ? new mongoose_1.default.Types.ObjectId(req.user.id) : undefined;
            const actorId = userId || (req.body.name || 'guest');
            const actorIp = req.ip || req.headers['x-forwarded-for'] || req.connection.remoteAddress;
            if (!meetingId) {
                return res.status(400).json({ error: 'Meeting ID is required' });
            }
            const meeting = await Meeting_1.default.findOne({ meetingId });
            if (!meeting) {
                return res.status(404).json({ error: 'Meeting not found' });
            }
            if (partRequired === 'create') {
                // Check if this is for recording or transcription
                const isRecording = req.body.action === 'record_start' || req.path.includes('record');
                const isTranscription = req.path.includes('transcript') && req.method === 'POST';
                if (isRecording) {
                    const { allowed, nonConsenting } = await (0, consentUtils_1.canRecordMeeting)(meetingId, actorId);
                    if (!allowed) {
                        // Log denied attempt
                        await AuditLog_1.default.create({
                            actor: actorId,
                            actorIp: typeof actorIp === 'string' ? actorIp : undefined,
                            meetingId,
                            action: 'recording_start_denied',
                            details: {
                                allowed: false,
                                nonConsenting: nonConsenting.map(p => ({ name: p.name, userId: p.userId })),
                                reason: 'Missing participant consents',
                            },
                            ts: new Date(),
                        });
                        return res.status(403).json({
                            error: 'Recording cannot be started: missing participant consents',
                            nonConsenting: nonConsenting.map(p => ({ name: p.name, role: p.role })),
                        });
                    }
                    // Log allowed recording
                    await AuditLog_1.default.create({
                        actor: actorId,
                        actorIp: typeof actorIp === 'string' ? actorIp : undefined,
                        meetingId,
                        action: 'recording_started',
                        details: {
                            allowed: true,
                            initiatedBy: userId?.toString() || 'guest',
                        },
                        ts: new Date(),
                    });
                }
                if (isTranscription) {
                    const { allowed, nonConsenting } = await (0, consentUtils_1.canTranscribeMeeting)(meetingId, actorId);
                    if (!allowed) {
                        // Log denied attempt
                        await AuditLog_1.default.create({
                            actor: actorId,
                            actorIp: typeof actorIp === 'string' ? actorIp : undefined,
                            meetingId,
                            action: 'transcript_creation_denied',
                            details: {
                                allowed: false,
                                nonConsenting: nonConsenting.map(p => ({ name: p.name, userId: p.userId })),
                                reason: 'Missing participant consents',
                            },
                            ts: new Date(),
                        });
                        return res.status(403).json({
                            error: 'Transcription cannot be created: missing participant consents',
                            nonConsenting: nonConsenting.map(p => ({ name: p.name, role: p.role })),
                        });
                    }
                    // Log allowed transcription
                    await AuditLog_1.default.create({
                        actor: actorId,
                        actorIp: typeof actorIp === 'string' ? actorIp : undefined,
                        meetingId,
                        action: 'transcript_created',
                        details: {
                            allowed: true,
                            createdBy: userId?.toString() || 'guest',
                        },
                        ts: new Date(),
                    });
                }
            }
            if (partRequired === 'access') {
                if (!userId) {
                    return res.status(401).json({ error: 'Authentication required for transcript access' });
                }
                const transcriptId = req.params.transcriptId;
                const { allowed, reason } = await (0, consentUtils_1.canAccessTranscript)(transcriptId, meetingId, userId);
                if (!allowed) {
                    // Log denied access attempt
                    await AuditLog_1.default.create({
                        actor: userId,
                        actorIp: typeof actorIp === 'string' ? actorIp : undefined,
                        meetingId,
                        action: 'transcript_access_attempt',
                        target: transcriptId ? { type: 'transcript', id: transcriptId } : undefined,
                        details: {
                            allowed: false,
                            reason: reason || 'Insufficient permissions',
                        },
                        ts: new Date(),
                    });
                    return res.status(403).json({
                        error: 'Access denied',
                        reason: reason || 'Insufficient permissions to access transcript',
                    });
                }
                // Log allowed access (will be logged in controller for actual access)
                // Just pass through here
            }
            next();
        }
        catch (error) {
            console.error('Consent middleware error:', error);
            return res.status(500).json({ error: 'Internal server error during consent check' });
        }
    };
}
