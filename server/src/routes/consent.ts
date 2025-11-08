import express from 'express';
import { body } from 'express-validator';
import { authMiddleware, optionalAuthMiddleware } from '../middleware/authMiddleware';
import { consentMiddleware } from '../middleware/consentMiddleware';
import {
  getMyConsent,
  updateMyConsent,
  setSessionConsent,
  revokeConsent,
  getAuditLog,
  accessTranscript,
  exportTranscript,
} from '../controllers/consentController';

const router = express.Router();

/**
 * GET /consent/me
 * Get current user consent defaults and session consent (if meetingId query provided)
 */
router.get('/me', authMiddleware, getMyConsent);

/**
 * PUT /consent/me
 * Update user consent defaults
 */
router.put(
  '/me',
  authMiddleware,
  [
    body('transcriptAllowed').optional().isBoolean().withMessage('transcriptAllowed must be a boolean'),
    body('recordingAllowed').optional().isBoolean().withMessage('recordingAllowed must be a boolean'),
    body('shareTranscripts')
      .optional()
      .isIn(['none', 'host-only', 'organization', 'public'])
      .withMessage('shareTranscripts must be one of: none, host-only, organization, public'),
    body('consentSource').optional().isString().trim(),
  ],
  updateMyConsent
);

/**
 * POST /consent/meetings/:meetingId
 * Set session-level consent for a participant in a meeting
 * Note: Optional auth - can be called with or without auth token
 */
router.post(
  '/meetings/:meetingId',
  optionalAuthMiddleware, // Optional auth - extracts user if token present, otherwise continues as guest
  [
    body('transcriptAllowed').optional().isBoolean().withMessage('transcriptAllowed must be a boolean'),
    body('recordingAllowed').optional().isBoolean().withMessage('recordingAllowed must be a boolean'),
    body('consentSource').optional().isString().trim(),
    body('name').optional().isString().trim(),
  ],
  setSessionConsent
);

/**
 * POST /consent/revoke
 * Globally revoke consent for specified scopes
 */
router.post(
  '/revoke',
  authMiddleware,
  [
    body('scopes')
      .isArray({ min: 1 })
      .withMessage('scopes must be a non-empty array'),
    body('scopes.*')
      .isIn(['transcript', 'recording'])
      .withMessage('Each scope must be either "transcript" or "recording"'),
    body('reason').optional().isString().trim(),
  ],
  revokeConsent
);

/**
 * GET /consent/audit
 * Get audit log entries (admin - for now, any authenticated user can access)
 * TODO: Add admin role check middleware
 */
router.get('/audit', authMiddleware, getAuditLog);

/**
 * POST /consent/meetings/:meetingId/transcripts/:transcriptId/access
 * Attempt to access transcript content (consent check via middleware)
 */
router.post(
  '/meetings/:meetingId/transcripts/:transcriptId/access',
  authMiddleware,
  consentMiddleware('access'),
  accessTranscript
);

/**
 * POST /consent/meetings/:meetingId/transcripts/:transcriptId/export
 * Export transcript (consent check via middleware)
 */
router.post(
  '/meetings/:meetingId/transcripts/:transcriptId/export',
  authMiddleware,
  consentMiddleware('access'),
  exportTranscript
);

export default router;

