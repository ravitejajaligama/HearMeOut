"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const express_validator_1 = require("express-validator");
const authMiddleware_1 = require("../middleware/authMiddleware");
const consentMiddleware_1 = require("../middleware/consentMiddleware");
const consentController_1 = require("../controllers/consentController");
const router = express_1.default.Router();
/**
 * GET /consent/me
 * Get current user consent defaults and session consent (if meetingId query provided)
 */
router.get('/me', authMiddleware_1.authMiddleware, consentController_1.getMyConsent);
/**
 * PUT /consent/me
 * Update user consent defaults
 */
router.put('/me', authMiddleware_1.authMiddleware, [
    (0, express_validator_1.body)('transcriptAllowed').optional().isBoolean().withMessage('transcriptAllowed must be a boolean'),
    (0, express_validator_1.body)('recordingAllowed').optional().isBoolean().withMessage('recordingAllowed must be a boolean'),
    (0, express_validator_1.body)('shareTranscripts')
        .optional()
        .isIn(['none', 'host-only', 'organization', 'public'])
        .withMessage('shareTranscripts must be one of: none, host-only, organization, public'),
    (0, express_validator_1.body)('consentSource').optional().isString().trim(),
], consentController_1.updateMyConsent);
/**
 * POST /consent/meetings/:meetingId
 * Set session-level consent for a participant in a meeting
 * Note: Optional auth - can be called with or without auth token
 */
router.post('/meetings/:meetingId', authMiddleware_1.optionalAuthMiddleware, // Optional auth - extracts user if token present, otherwise continues as guest
[
    (0, express_validator_1.body)('transcriptAllowed').optional().isBoolean().withMessage('transcriptAllowed must be a boolean'),
    (0, express_validator_1.body)('recordingAllowed').optional().isBoolean().withMessage('recordingAllowed must be a boolean'),
    (0, express_validator_1.body)('consentSource').optional().isString().trim(),
    (0, express_validator_1.body)('name').optional().isString().trim(),
], consentController_1.setSessionConsent);
/**
 * POST /consent/revoke
 * Globally revoke consent for specified scopes
 */
router.post('/revoke', authMiddleware_1.authMiddleware, [
    (0, express_validator_1.body)('scopes')
        .isArray({ min: 1 })
        .withMessage('scopes must be a non-empty array'),
    (0, express_validator_1.body)('scopes.*')
        .isIn(['transcript', 'recording'])
        .withMessage('Each scope must be either "transcript" or "recording"'),
    (0, express_validator_1.body)('reason').optional().isString().trim(),
], consentController_1.revokeConsent);
/**
 * GET /consent/audit
 * Get audit log entries (admin - for now, any authenticated user can access)
 * TODO: Add admin role check middleware
 */
router.get('/audit', authMiddleware_1.authMiddleware, consentController_1.getAuditLog);
/**
 * POST /consent/meetings/:meetingId/transcripts/:transcriptId/access
 * Attempt to access transcript content (consent check via middleware)
 */
router.post('/meetings/:meetingId/transcripts/:transcriptId/access', authMiddleware_1.authMiddleware, (0, consentMiddleware_1.consentMiddleware)('access'), consentController_1.accessTranscript);
/**
 * POST /consent/meetings/:meetingId/transcripts/:transcriptId/export
 * Export transcript (consent check via middleware)
 */
router.post('/meetings/:meetingId/transcripts/:transcriptId/export', authMiddleware_1.authMiddleware, (0, consentMiddleware_1.consentMiddleware)('access'), consentController_1.exportTranscript);
exports.default = router;
