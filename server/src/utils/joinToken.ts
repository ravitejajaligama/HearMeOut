import jwt, { SignOptions } from 'jsonwebtoken';
import config from '../config';

export interface JoinTokenPayload {
  meetingId: string;
  sub: string | null; // userId or null for guests
  role: 'host' | 'participant' | 'guest';
  iat?: number;
  exp?: number;
}

/**
 * Sign a short-lived join token for meeting access
 * Used for peer authentication in signaling and REST API
 * 
 * @param payload - Token payload with meetingId, userId (optional), and role
 * @returns Signed JWT token
 */
export const signJoinToken = (payload: {
  meetingId: string;
  userId?: string | null;
  role: 'host' | 'participant' | 'guest';
}): string => {
  const tokenPayload: JoinTokenPayload = {
    meetingId: payload.meetingId,
    sub: payload.userId || null,
    role: payload.role,
  };

  const options: SignOptions = {
    expiresIn: config.meeting.joinTokenExpiresIn as any,
  };

  return jwt.sign(tokenPayload, config.meeting.joinTokenSecret, options);
};

/**
 * Verify and decode a join token
 * 
 * @param token - JWT token to verify
 * @returns Decoded payload if valid
 * @throws Error if token is invalid or expired
 */
export const verifyJoinToken = (token: string): JoinTokenPayload => {
  try {
    const decoded = jwt.verify(
      token,
      config.meeting.joinTokenSecret
    ) as JoinTokenPayload;
    return decoded;
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      throw new Error('Invalid join token');
    }
    if (error instanceof jwt.TokenExpiredError) {
      throw new Error('Join token expired');
    }
    throw new Error('Join token verification failed');
  }
};

/**
 * Generate a peer join token for signaling
 * This is a short-lived token that proves membership to the meeting
 * 
 * @param meetingId - Meeting ID
 * @param userId - User ID (optional for guests)
 * @param role - Participant role
 * @returns Signed peer join token
 */
export const generatePeerJoinToken = (
  meetingId: string,
  userId?: string | null,
  role: 'host' | 'participant' | 'guest' = 'participant'
): string => {
  return signJoinToken({
    meetingId,
    userId: userId || null,
    role,
  });
};

/**
 * Decode a join token without verification (use cautiously)
 * 
 * @param token - JWT token to decode
 * @returns Decoded payload or null if invalid
 */
export const decodeJoinToken = (token: string): JoinTokenPayload | null => {
  try {
    return jwt.decode(token) as JoinTokenPayload;
  } catch (error) {
    return null;
  }
};

