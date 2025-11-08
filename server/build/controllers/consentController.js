"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getMyConsent = getMyConsent;
exports.updateMyConsent = updateMyConsent;
exports.setSessionConsent = setSessionConsent;
exports.revokeConsent = revokeConsent;
exports.getAuditLog = getAuditLog;
exports.accessTranscript = accessTranscript;
exports.exportTranscript = exportTranscript;
const mongoose_1 = __importDefault(require("mongoose"));
const Consent_1 = __importDefault(require("../models/Consent"));
const Meeting_1 = __importDefault(require("../models/Meeting"));
const AuditLog_1 = __importDefault(require("../models/AuditLog"));
const consentUtils_1 = require("../utils/consentUtils");
/**
 * GET /consent/me
 * Get current user consent defaults and session consent if meetingId provided
 */
async function getMyConsent(req, res) {
    try {
        const userId = new mongoose_1.default.Types.ObjectId(req.user.id);
        const meetingId = req.query.meetingId;
        const userConsent = await (0, consentUtils_1.getUserConsent)(userId);
        let sessionConsent = null;
        if (meetingId) {
            const meeting = await Meeting_1.default.findOne({ meetingId }).populate('participants.user');
            if (meeting) {
                const participant = meeting.participants.find((p) => p.user && p.user.toString() === userId.toString());
                if (participant && participant.consent) {
                    sessionConsent = participant.consent;
                }
            }
        }
        res.status(200).json({
            userConsent,
            ...(sessionConsent && { sessionConsent }),
        });
    }
    catch (error) {
        console.error('Error getting consent:', error);
        res.status(500).json({ error: 'Failed to retrieve consent information' });
    }
}
/**
 * PUT /consent/me
 * Update user consent defaults
 */
async function updateMyConsent(req, res) {
    try {
        const userId = new mongoose_1.default.Types.ObjectId(req.user.id);
        const { transcriptAllowed, recordingAllowed, shareTranscripts, consentSource } = req.body;
        let consent = await Consent_1.default.findOne({ user: userId });
        const updateData = {};
        if (transcriptAllowed !== undefined)
            updateData.transcriptAllowed = transcriptAllowed;
        if (recordingAllowed !== undefined)
            updateData.recordingAllowed = recordingAllowed;
        if (shareTranscripts !== undefined)
            updateData.shareTranscripts = shareTranscripts;
        if (consentSource !== undefined)
            updateData.consentSource = consentSource;
        // Set consentGivenAt if granting consent
        if ((transcriptAllowed === true || recordingAllowed === true) && !consent?.consentGivenAt) {
            updateData.consentGivenAt = new Date();
        }
        if (consent) {
            Object.assign(consent, updateData);
            await consent.save();
        }
        else {
            consent = await Consent_1.default.create({
                user: userId,
                transcriptAllowed: transcriptAllowed ?? false,
                recordingAllowed: recordingAllowed ?? false,
                shareTranscripts: shareTranscripts || 'host-only',
                consentGivenAt: updateData.consentGivenAt || null,
                consentSource: consentSource || 'settings',
            });
        }
        // Create audit log
        const action = consent.consentGivenAt ? 'consent_granted' : 'consent_updated';
        await AuditLog_1.default.create({
            actor: userId,
            actorIp: req.ip || req.headers['x-forwarded-for'] || req.connection.remoteAddress,
            action,
            details: {
                transcriptAllowed: consent.transcriptAllowed,
                recordingAllowed: consent.recordingAllowed,
                shareTranscripts: consent.shareTranscripts,
                consentSource: consent.consentSource,
            },
            ts: new Date(),
        });
        res.status(200).json({
            userConsent: {
                transcriptAllowed: consent.transcriptAllowed,
                recordingAllowed: consent.recordingAllowed,
                shareTranscripts: consent.shareTranscripts,
                consentGivenAt: consent.consentGivenAt,
                consentSource: consent.consentSource,
            },
        });
    }
    catch (error) {
        console.error('Error updating consent:', error);
        res.status(500).json({ error: 'Failed to update consent' });
    }
}
/**
 * POST /meetings/:meetingId/consent
 * Set session-level consent for a participant in a meeting
 */
async function setSessionConsent(req, res) {
    try {
        const meetingId = req.params.meetingId;
        const { transcriptAllowed, recordingAllowed, consentSource, name } = req.body;
        const userId = req.user?.id ? new mongoose_1.default.Types.ObjectId(req.user.id) : undefined;
        const meeting = await Meeting_1.default.findOne({ meetingId });
        if (!meeting) {
            res.status(404).json({ error: 'Meeting not found' });
            return;
        }
        if (!meeting.isActive) {
            res.status(410).json({ error: 'Meeting has ended' });
            return;
        }
        // Find participant
        let participant;
        if (userId) {
            participant = meeting.participants.find((p) => {
                if (!p.user || p.leftAt)
                    return false;
                const pUserId = p.user instanceof mongoose_1.default.Types.ObjectId
                    ? p.user.toString()
                    : p.user?.toString?.() || String(p.user);
                const searchUserId = userId ? (userId instanceof mongoose_1.default.Types.ObjectId
                    ? userId.toString()
                    : String(userId)) : '';
                return pUserId === searchUserId;
            });
        }
        else if (name) {
            participant = meeting.participants.find((p) => p.name === name && !p.leftAt);
        }
        if (!participant) {
            // If not found, check if we can create/update one
            if (userId || name) {
                // Add participant if they don't exist (in case they joined but aren't in the list yet)
                const newParticipant = {
                    name: name || 'Guest',
                    role: userId && userId.toString() === meeting.host.toString() ? 'host' : 'participant',
                    muted: false,
                    joinedAt: new Date(),
                    leftAt: null,
                };
                if (userId) {
                    newParticipant.user = userId;
                }
                meeting.participants.push(newParticipant);
                participant = meeting.participants[meeting.participants.length - 1];
                await meeting.save();
                // Reload to get the participant reference
                await meeting.populate('participants.user');
            }
            else {
                res.status(404).json({ error: 'Participant not found in meeting. Please join the meeting first.' });
                return;
            }
        }
        // Update session consent
        participant.consent = {
            transcriptAllowed: transcriptAllowed ?? false,
            recordingAllowed: recordingAllowed ?? false,
            consentAt: new Date(),
            consentSource: consentSource || 'join-modal',
        };
        await meeting.save();
        // Create audit log
        await AuditLog_1.default.create({
            actor: userId || name || 'guest',
            actorIp: req.ip || req.headers['x-forwarded-for'] || req.connection.remoteAddress,
            meetingId,
            action: 'consent_granted',
            details: {
                transcriptAllowed: participant.consent.transcriptAllowed,
                recordingAllowed: participant.consent.recordingAllowed,
                consentSource: participant.consent.consentSource,
                participantName: participant.name,
                participantRole: participant.role,
                note: 'Session-level consent (overrides user defaults for this meeting)',
            },
            ts: new Date(),
        });
        res.status(200).json({
            participantConsent: participant.consent,
            message: 'Session consent recorded. This consent applies only to this meeting and overrides your default preferences for this session.',
        });
    }
    catch (error) {
        console.error('Error setting session consent:', error);
        res.status(500).json({ error: 'Failed to set session consent' });
    }
}
/**
 * POST /consent/revoke
 * Globally revoke consent for specified scopes
 */
async function revokeConsent(req, res) {
    try {
        const userId = new mongoose_1.default.Types.ObjectId(req.user.id);
        const { scopes, reason } = req.body;
        if (!scopes || !Array.isArray(scopes)) {
            res.status(400).json({ error: 'Scopes array is required' });
            return;
        }
        const consent = await Consent_1.default.findOne({ user: userId });
        if (!consent) {
            res.status(404).json({ error: 'No consent record found' });
            return;
        }
        const updates = {};
        if (scopes.includes('transcript')) {
            updates.transcriptAllowed = false;
        }
        if (scopes.includes('recording')) {
            updates.recordingAllowed = false;
        }
        Object.assign(consent, updates);
        await consent.save();
        // Create audit log
        await AuditLog_1.default.create({
            actor: userId,
            actorIp: req.ip || req.headers['x-forwarded-for'] || req.connection.remoteAddress,
            action: 'consent_revoked',
            details: {
                scopes,
                reason: reason || 'User requested revocation',
                transcriptAllowed: consent.transcriptAllowed,
                recordingAllowed: consent.recordingAllowed,
                note: 'Future recordings/transcriptions will be blocked. Existing media may need manual review/deletion.',
            },
            ts: new Date(),
        });
        // TODO: Integrate with recording pipeline to stop/delete ongoing recordings
        // This should trigger:
        // 1. Stop any active recordings for this user
        // 2. Flag existing recordings for review/deletion (manual process)
        // 3. Notify meeting hosts about consent revocation
        res.status(200).json({
            message: 'Consent revoked successfully',
            userConsent: {
                transcriptAllowed: consent.transcriptAllowed,
                recordingAllowed: consent.recordingAllowed,
                shareTranscripts: consent.shareTranscripts,
            },
        });
    }
    catch (error) {
        console.error('Error revoking consent:', error);
        res.status(500).json({ error: 'Failed to revoke consent' });
    }
}
/**
 * GET /consent/audit
 * Get audit log entries (admin only)
 */
async function getAuditLog(req, res) {
    try {
        const userId = req.user?.id;
        const format = req.query.format;
        const meetingId = req.query.meetingId;
        const actor = req.query.actor;
        const action = req.query.action;
        const from = req.query.from;
        const to = req.query.to;
        const limit = parseInt(req.query.limit || '50', 10);
        // Build query
        const query = {};
        if (meetingId)
            query.meetingId = meetingId;
        if (actor)
            query.actor = actor;
        if (action)
            query.action = action;
        if (from || to) {
            query.ts = {};
            if (from)
                query.ts.$gte = new Date(from);
            if (to)
                query.ts.$lte = new Date(to);
        }
        const logs = await AuditLog_1.default.find(query)
            .sort({ ts: -1 })
            .limit(limit)
            .lean();
        if (format === 'csv') {
            // Generate CSV
            const headers = ['Timestamp', 'Actor', 'Action', 'Meeting ID', 'Details'];
            const rows = logs.map((log) => [
                log.ts.toISOString(),
                typeof log.actor === 'object' ? log.actor.toString() : log.actor,
                log.action,
                log.meetingId || '',
                JSON.stringify(log.details),
            ]);
            const csv = [headers.join(','), ...rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))].join('\n');
            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', 'attachment; filename="consent-audit-log.csv"');
            res.status(200).send(csv);
        }
        else {
            res.status(200).json({
                logs,
                count: logs.length,
                query,
            });
        }
    }
    catch (error) {
        console.error('Error getting audit log:', error);
        res.status(500).json({ error: 'Failed to retrieve audit log' });
    }
}
/**
 * POST /meetings/:meetingId/transcripts/:transcriptId/access
 * Attempt to access transcript content
 */
async function accessTranscript(req, res) {
    try {
        const userId = new mongoose_1.default.Types.ObjectId(req.user.id);
        const meetingId = req.params.meetingId;
        const transcriptId = req.params.transcriptId;
        // Consent check is done by middleware, if we reach here, access is allowed
        // This is a placeholder - actual transcript retrieval would happen here
        // TODO: Integrate with transcript storage/retrieval service
        // Log successful access
        await AuditLog_1.default.create({
            actor: userId,
            actorIp: req.ip || req.headers['x-forwarded-for'] || req.connection.remoteAddress,
            meetingId,
            action: 'transcript_access_attempt',
            target: { type: 'transcript', id: transcriptId },
            details: {
                allowed: true,
                accessedAt: new Date().toISOString(),
            },
            ts: new Date(),
        });
        res.status(200).json({
            message: 'Access granted',
            transcriptId,
            meetingId,
            // TODO: Return actual transcript or signed download URL
            note: 'Transcript retrieval not yet implemented. This endpoint verifies consent.',
        });
    }
    catch (error) {
        console.error('Error accessing transcript:', error);
        res.status(500).json({ error: 'Failed to access transcript' });
    }
}
/**
 * POST /meetings/:meetingId/transcripts/:transcriptId/export
 * Export transcript (generate download link or export record)
 */
async function exportTranscript(req, res) {
    try {
        const userId = new mongoose_1.default.Types.ObjectId(req.user.id);
        const meetingId = req.params.meetingId;
        const transcriptId = req.params.transcriptId;
        const format = req.body.format || 'txt';
        // Consent check is done by middleware, if we reach here, access is allowed
        // TODO: Generate signed short-lived download URL
        // TODO: Store export record
        // TODO: Integrate with actual transcript export service
        // Log export
        await AuditLog_1.default.create({
            actor: userId,
            actorIp: req.ip || req.headers['x-forwarded-for'] || req.connection.remoteAddress,
            meetingId,
            action: 'transcript_exported',
            target: { type: 'transcript', id: transcriptId },
            details: {
                format,
                exportedAt: new Date().toISOString(),
                // TODO: Add expiry for download link
                note: 'Transcript export not yet fully implemented. This endpoint verifies consent and logs export.',
            },
            ts: new Date(),
        });
        res.status(200).json({
            message: 'Transcript export initiated',
            transcriptId,
            meetingId,
            format,
            // TODO: Return signed download URL with expiry
            note: 'Export link generation not yet implemented. This endpoint verifies consent.',
        });
    }
    catch (error) {
        console.error('Error exporting transcript:', error);
        res.status(500).json({ error: 'Failed to export transcript' });
    }
}
