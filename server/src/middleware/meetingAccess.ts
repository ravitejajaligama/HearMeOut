import { Request, Response, NextFunction } from 'express';
import Meeting from '../models/Meeting';
import { verifyJoinToken, JoinTokenPayload } from '../utils/joinToken';
import { verifyToken, JwtPayload } from '../utils/jwt';

// Extend Express Request interface
declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
      };
      meeting?: any; // Meeting document
      participant?: {
        user?: string;
        name: string;
        role: 'host' | 'participant' | 'guest';
        muted: boolean;
      };
      peerToken?: JoinTokenPayload; // Peer join token payload
    }
  }
}

/**
 * Middleware to verify meeting access
 * Accepts either:
 * 1. Standard JWT token (Bearer <token>) - verifies user is host/participant
 * 2. Peer join token (Peer <token>) - verifies membership to meeting
 * 
 * Attaches req.meeting and req.participant if successful
 */
export const meetingAccess = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    const meetingId = req.params.meetingId;

    if (!meetingId) {
      res.status(400).json({
        error: 'Meeting ID is required',
      });
      return;
    }

    // Find the meeting
    const meeting = await Meeting.findOne({ meetingId });

    if (!meeting) {
      res.status(404).json({
        error: 'Meeting not found',
      });
      return;
    }

    // Check if meeting is ended
    if (!meeting.isActive) {
      res.status(410).json({
        error: 'Meeting has ended',
      });
      return;
    }

    // Attach meeting to request
    req.meeting = meeting;

    // Try to verify as peer token first
    if (authHeader && authHeader.startsWith('Peer ')) {
      const peerToken = authHeader.substring(5);

      try {
        const decoded: JoinTokenPayload = verifyJoinToken(peerToken);

        // Verify token is for this meeting
        if (decoded.meetingId !== meetingId) {
          res.status(403).json({
            error: 'Token does not match meeting',
          });
          return;
        }

        // Find participant based on token info
        let participant;
        if (decoded.sub) {
          // Authenticated user
          participant = meeting.participants.find(
            (p) => p.user && p.user.toString() === decoded.sub
          );
        } else {
          // Guest - find by role or name if available
          participant = meeting.participants.find(
            (p) => p.role === decoded.role && !p.leftAt
          );
        }

        if (!participant || participant.leftAt) {
          res.status(403).json({
            error: 'Participant not found or has left',
          });
          return;
        }

        // Attach participant and peer token
        req.participant = {
          user: participant.user?.toString(),
          name: participant.name,
          role: participant.role,
          muted: participant.muted,
        };
        req.peerToken = decoded;

        next();
        return;
      } catch (error: any) {
        // Peer token verification failed, try JWT
        // Fall through to JWT verification
      }
    }

    // Try standard JWT token verification
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);

      try {
        const decoded: JwtPayload = verifyToken(token);

        // Find participant by user ID
        const participant = meeting.participants.find(
          (p) => p.user && p.user.toString() === decoded.sub && !p.leftAt
        );

        if (participant) {
          req.user = {
            id: decoded.sub,
            email: decoded.email,
          };
          req.participant = {
            user: participant.user?.toString(),
            name: participant.name,
            role: participant.role,
            muted: participant.muted,
          };
          next();
          return;
        }

        // Check if user is the host
        if (meeting.host.toString() === decoded.sub) {
          req.user = {
            id: decoded.sub,
            email: decoded.email,
          };
          // Host might not be in participants list, add default
          req.participant = {
            user: decoded.sub,
            name: 'Host',
            role: 'host',
            muted: false,
          };
          next();
          return;
        }

        // User is authenticated but not a participant
        res.status(403).json({
          error: 'You are not a participant in this meeting',
        });
        return;
      } catch (error: any) {
        // JWT verification failed
        res.status(401).json({
          error: 'Invalid or expired token',
        });
        return;
      }
    }

    // No valid authentication provided
    // Check if meeting is public and allow access with limited info
    if (meeting.isPublic) {
      // For public meetings without auth, we allow read-only access
      // but no participant info attached
      next();
      return;
    }

    // Private meeting requires authentication
    res.status(401).json({
      error: 'Authentication required. Provide Bearer token or Peer token.',
    });
  } catch (error: any) {
    console.error('Meeting access middleware error:', error);
    res.status(500).json({
      error: 'Failed to verify meeting access',
      message: error.message,
    });
  }
};

/**
 * Middleware to verify user is the host
 * Must be used after meetingAccess middleware
 */
export const requireHost = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  if (!req.meeting) {
    res.status(500).json({
      error: 'Meeting not attached to request. Use meetingAccess middleware first.',
    });
    return;
  }

  const isHost =
    (req.user && req.meeting.host.toString() === req.user.id) ||
    (req.participant && req.participant.role === 'host');

  if (!isHost) {
    res.status(403).json({
      error: 'Only the meeting host can perform this action',
    });
    return;
  }

  next();
};

/**
 * Middleware to verify user is participant or host
 * Must be used after meetingAccess middleware
 */
export const requireParticipant = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  if (!req.meeting) {
    res.status(500).json({
      error: 'Meeting not attached to request. Use meetingAccess middleware first.',
    });
    return;
  }

  if (!req.participant && !req.user) {
    res.status(403).json({
      error: 'You must be a participant in this meeting',
    });
    return;
  }

  next();
};

