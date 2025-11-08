import { Router } from 'express';
import { body, param, query } from 'express-validator';
import { authMiddleware } from '../middleware/authMiddleware';
import { meetingAccess, requireHost, requireParticipant } from '../middleware/meetingAccess';
import {
  createMeeting,
  joinMeeting,
  getParticipants,
  meetingControls,
  getUserMeetings,
  deleteMeeting,
  getMeetingStatus,
} from '../controllers/meetingsController';

const router = Router();

/**
 * @route   POST /meetings/create
 * @desc    Create a new meeting
 * @access  Private (requires JWT)
 */
router.post(
  '/create',
  authMiddleware,
  [
    body('title')
      .trim()
      .notEmpty()
      .withMessage('Title is required')
      .isLength({ min: 1, max: 200 })
      .withMessage('Title must be between 1 and 200 characters'),
    body('isPublic')
      .optional()
      .isBoolean()
      .withMessage('isPublic must be a boolean'),
  ],
  createMeeting
);

/**
 * @route   POST /meetings/:meetingId/join
 * @desc    Join a meeting
 * @access  Public (optional auth, requires joinToken for private meetings)
 */
router.post(
  '/:meetingId/join',
  [
    param('meetingId')
      .notEmpty()
      .withMessage('Meeting ID is required')
      .isLength({ min: 10, max: 10 })
      .withMessage('Meeting ID must be 10 characters'),
    body('joinToken')
      .optional()
      .isString()
      .withMessage('Join token must be a string'),
    body('name')
      .optional()
      .trim()
      .isLength({ min: 1, max: 100 })
      .withMessage('Name must be between 1 and 100 characters'),
  ],
  // Note: authMiddleware is intentionally omitted - joinMeeting handles optional auth
  joinMeeting
);

/**
 * @route   GET /meetings/:meetingId/participants
 * @desc    Get meeting participants
 * @access  Private (requires JWT or Peer token)
 */
router.get(
  '/:meetingId/participants',
  [
    param('meetingId')
      .notEmpty()
      .withMessage('Meeting ID is required'),
  ],
  meetingAccess,
  getParticipants
);

/**
 * @route   POST /meetings/:meetingId/controls
 * @desc    Meeting controls (mute/unmute/end/record)
 * @access  Private (requires JWT or Peer token, permissions vary by action)
 */
router.post(
  '/:meetingId/controls',
  [
    param('meetingId')
      .notEmpty()
      .withMessage('Meeting ID is required'),
    body('action')
      .isIn(['mute', 'unmute', 'end', 'record_start', 'record_stop'])
      .withMessage('Invalid action'),
    body('targetParticipantId')
      .optional()
      .isString()
      .withMessage('Target participant ID must be a string'),
  ],
  meetingAccess,
  requireParticipant,
  meetingControls
);

/**
 * @route   GET /meetings
 * @desc    Get user's meetings (hosting or participating)
 * @access  Private (requires JWT)
 */
router.get(
  '/',
  authMiddleware,
  [
    query('page')
      .optional()
      .isInt({ min: 1 })
      .withMessage('Page must be a positive integer'),
    query('limit')
      .optional()
      .isInt({ min: 1, max: 100 })
      .withMessage('Limit must be between 1 and 100'),
  ],
  getUserMeetings
);

/**
 * @route   GET /meetings/:meetingId/status
 * @desc    Get meeting runtime status
 * @access  Public (basic meeting info)
 */
router.get(
  '/:meetingId/status',
  [
    param('meetingId')
      .notEmpty()
      .withMessage('Meeting ID is required'),
  ],
  meetingAccess,
  getMeetingStatus
);

/**
 * @route   DELETE /meetings/:meetingId
 * @desc    Delete/End meeting (host only)
 * @access  Private (requires JWT, host only)
 */
router.delete(
  '/:meetingId',
  [
    param('meetingId')
      .notEmpty()
      .withMessage('Meeting ID is required'),
  ],
  authMiddleware,
  meetingAccess,
  requireHost,
  deleteMeeting
);

export default router;

