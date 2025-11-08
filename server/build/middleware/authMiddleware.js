"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.optionalAuthMiddleware = exports.authMiddleware = void 0;
const jwt_1 = require("../utils/jwt");
/**
 * Middleware to verify JWT token and attach user to request
 * Expects Authorization header with format: Bearer <token>
 */
const authMiddleware = async (req, res, next) => {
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
        const decoded = (0, jwt_1.verifyToken)(token);
        // Attach user info to request
        req.user = {
            id: decoded.sub,
            email: decoded.email,
        };
        next();
    }
    catch (error) {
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
exports.authMiddleware = authMiddleware;
/**
 * Optional middleware - extracts user from token if present, but doesn't require it
 * Useful for routes that work differently for authenticated vs. unauthenticated users
 */
const optionalAuthMiddleware = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith('Bearer ')) {
            const token = authHeader.substring(7);
            if (token) {
                const decoded = (0, jwt_1.verifyToken)(token);
                req.user = {
                    id: decoded.sub,
                    email: decoded.email,
                };
            }
        }
    }
    catch (error) {
        // Silently fail for optional auth - don't set req.user
    }
    next();
};
exports.optionalAuthMiddleware = optionalAuthMiddleware;
