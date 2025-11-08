"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const express_validator_1 = require("express-validator");
const authMiddleware_1 = require("../middleware/authMiddleware");
const meetingAccess_1 = require("../middleware/meetingAccess");
const meetingsController_1 = require("../controllers/meetingsController");
const router = (0, express_1.Router)();
/**
 * @route   POST /meetings/create
 * @desc    Create a new meeting
 * @access  Private (requires JWT)
 */
router.post('/create', authMiddleware_1.authMiddleware, [
    (0, express_validator_1.body)('title')
        .trim()
        .notEmpty()
        .withMessage('Title is required')
        .isLength({ min: 1, max: 200 })
        .withMessage('Title must be between 1 and 200 characters'),
    (0, express_validator_1.body)('isPublic')
        .optional()
        .isBoolean()
        .withMessage('isPublic must be a boolean'),
], meetingsController_1.createMeeting);
/**
 * @route   POST /meetings/:meetingId/join
 * @desc    Join a meeting
 * @access  Public (optional auth, requires joinToken for private meetings)
 */
router.post('/:meetingId/join', [
    (0, express_validator_1.param)('meetingId')
        .notEmpty()
        .withMessage('Meeting ID is required')
        .isLength({ min: 10, max: 10 })
        .withMessage('Meeting ID must be 10 characters'),
    (0, express_validator_1.body)('joinToken')
        .optional()
        .isString()
        .withMessage('Join token must be a string'),
    (0, express_validator_1.body)('name')
        .optional()
        .trim()
        .isLength({ min: 1, max: 100 })
        .withMessage('Name must be between 1 and 100 characters'),
], 
// Note: authMiddleware is intentionally omitted - joinMeeting handles optional auth
meetingsController_1.joinMeeting);
/**
 * @route   GET /meetings/:meetingId/participants
 * @desc    Get meeting participants
 * @access  Private (requires JWT or Peer token)
 */
router.get('/:meetingId/participants', [
    (0, express_validator_1.param)('meetingId')
        .notEmpty()
        .withMessage('Meeting ID is required'),
], meetingAccess_1.meetingAccess, meetingsController_1.getParticipants);
/**
 * @route   POST /meetings/:meetingId/controls
 * @desc    Meeting controls (mute/unmute/end/record)
 * @access  Private (requires JWT or Peer token, permissions vary by action)
 */
router.post('/:meetingId/controls', [
    (0, express_validator_1.param)('meetingId')
        .notEmpty()
        .withMessage('Meeting ID is required'),
    (0, express_validator_1.body)('action')
        .isIn(['mute', 'unmute', 'end', 'record_start', 'record_stop'])
        .withMessage('Invalid action'),
    (0, express_validator_1.body)('targetParticipantId')
        .optional()
        .isString()
        .withMessage('Target participant ID must be a string'),
], meetingAccess_1.meetingAccess, meetingAccess_1.requireParticipant, meetingsController_1.meetingControls);
/**
 * @route   GET /meetings
 * @desc    Get user's meetings (hosting or participating)
 * @access  Private (requires JWT)
 */
router.get('/', authMiddleware_1.authMiddleware, [
    (0, express_validator_1.query)('page')
        .optional()
        .isInt({ min: 1 })
        .withMessage('Page must be a positive integer'),
    (0, express_validator_1.query)('limit')
        .optional()
        .isInt({ min: 1, max: 100 })
        .withMessage('Limit must be between 1 and 100'),
], meetingsController_1.getUserMeetings);
/**
 * @route   GET /meetings/:meetingId/status
 * @desc    Get meeting runtime status
 * @access  Public (basic meeting info)
 */
router.get('/:meetingId/status', [
    (0, express_validator_1.param)('meetingId')
        .notEmpty()
        .withMessage('Meeting ID is required'),
], meetingAccess_1.meetingAccess, meetingsController_1.getMeetingStatus);
/**
 * @route   DELETE /meetings/:meetingId
 * @desc    Delete/End meeting (host only)
 * @access  Private (requires JWT, host only)
 */
router.delete('/:meetingId', [
    (0, express_validator_1.param)('meetingId')
        .notEmpty()
        .withMessage('Meeting ID is required'),
], authMiddleware_1.authMiddleware, meetingAccess_1.meetingAccess, meetingAccess_1.requireHost, meetingsController_1.deleteMeeting);
exports.default = router;
