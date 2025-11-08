"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.decodeJoinToken = exports.generatePeerJoinToken = exports.verifyJoinToken = exports.signJoinToken = void 0;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const config_1 = __importDefault(require("../config"));
/**
 * Sign a short-lived join token for meeting access
 * Used for peer authentication in signaling and REST API
 *
 * @param payload - Token payload with meetingId, userId (optional), and role
 * @returns Signed JWT token
 */
const signJoinToken = (payload) => {
    const tokenPayload = {
        meetingId: payload.meetingId,
        sub: payload.userId || null,
        role: payload.role,
    };
    const options = {
        expiresIn: config_1.default.meeting.joinTokenExpiresIn,
    };
    return jsonwebtoken_1.default.sign(tokenPayload, config_1.default.meeting.joinTokenSecret, options);
};
exports.signJoinToken = signJoinToken;
/**
 * Verify and decode a join token
 *
 * @param token - JWT token to verify
 * @returns Decoded payload if valid
 * @throws Error if token is invalid or expired
 */
const verifyJoinToken = (token) => {
    try {
        const decoded = jsonwebtoken_1.default.verify(token, config_1.default.meeting.joinTokenSecret);
        return decoded;
    }
    catch (error) {
        if (error instanceof jsonwebtoken_1.default.JsonWebTokenError) {
            throw new Error('Invalid join token');
        }
        if (error instanceof jsonwebtoken_1.default.TokenExpiredError) {
            throw new Error('Join token expired');
        }
        throw new Error('Join token verification failed');
    }
};
exports.verifyJoinToken = verifyJoinToken;
/**
 * Generate a peer join token for signaling
 * This is a short-lived token that proves membership to the meeting
 *
 * @param meetingId - Meeting ID
 * @param userId - User ID (optional for guests)
 * @param role - Participant role
 * @returns Signed peer join token
 */
const generatePeerJoinToken = (meetingId, userId, role = 'participant') => {
    return (0, exports.signJoinToken)({
        meetingId,
        userId: userId || null,
        role,
    });
};
exports.generatePeerJoinToken = generatePeerJoinToken;
/**
 * Decode a join token without verification (use cautiously)
 *
 * @param token - JWT token to decode
 * @returns Decoded payload or null if invalid
 */
const decodeJoinToken = (token) => {
    try {
        return jsonwebtoken_1.default.decode(token);
    }
    catch (error) {
        return null;
    }
};
exports.decodeJoinToken = decodeJoinToken;
