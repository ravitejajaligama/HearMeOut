import { Request, Response, NextFunction } from 'express';
import { verifyToken, JwtPayload } from '../utils/jwt';

// Extend Express Request interface to include user
declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
      };
    }
  }
}

/**
 * Middleware to verify JWT token and attach user to request
 * Expects Authorization header with format: Bearer <token>
 */
export const authMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // Get token from Authorization header
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        error: 'No token provided. Authorization header must be in format: Bearer <token>',
      });
      return;
    }

    // Extract token (remove 'Bearer ' prefix)
    const token = authHeader.substring(7);

    if (!token) {
      res.status(401).json({
        error: 'No token provided',
      });
      return;
    }

    // Verify token
    const decoded: JwtPayload = verifyToken(token);

    // Attach user info to request
    req.user = {
      id: decoded.sub,
      email: decoded.email,
    };

    next();
  } catch (error: any) {
    // Handle specific token errors
    if (error.message === 'Invalid token' || error.message === 'Token expired') {
      res.status(401).json({
        error: error.message,
      });
      return;
    }

    // Generic authentication error
    res.status(401).json({
      error: 'Authentication failed',
    });
  }
};

/**
 * Optional middleware - extracts user from token if present, but doesn't require it
 * Useful for routes that work differently for authenticated vs. unauthenticated users
 */
export const optionalAuthMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      if (token) {
        const decoded: JwtPayload = verifyToken(token);
        req.user = {
          id: decoded.sub,
          email: decoded.email,
        };
      }
    }
  } catch (error) {
    // Silently fail for optional auth - don't set req.user
  }
  next();
};

