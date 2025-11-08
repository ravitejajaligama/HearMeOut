"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.decodeToken = exports.verifyToken = exports.signToken = void 0;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const config_1 = __importDefault(require("../config"));
/**
 * Sign a JWT token with user information
 * @param userId - The user's unique identifier
 * @param email - The user's email address
 * @returns Signed JWT token
 */
const signToken = (userId, email) => {
    const payload = {
        sub: userId,
        email,
    };
    const options = {
        expiresIn: config_1.default.jwt.expiresIn,
    };
    return jsonwebtoken_1.default.sign(payload, config_1.default.jwt.secret, options);
};
exports.signToken = signToken;
/**
 * Verify and decode a JWT token
 * @param token - The JWT token to verify
 * @returns Decoded payload if valid
 * @throws Error if token is invalid or expired
 */
const verifyToken = (token) => {
    try {
        const decoded = jsonwebtoken_1.default.verify(token, config_1.default.jwt.secret);
        return decoded;
    }
    catch (error) {
        if (error instanceof jsonwebtoken_1.default.JsonWebTokenError) {
            throw new Error('Invalid token');
        }
        if (error instanceof jsonwebtoken_1.default.TokenExpiredError) {
            throw new Error('Token expired');
        }
        throw new Error('Token verification failed');
    }
};
exports.verifyToken = verifyToken;
/**
 * Decode a JWT token without verification (use cautiously)
 * @param token - The JWT token to decode
 * @returns Decoded payload or null if invalid
 */
const decodeToken = (token) => {
    try {
        return jsonwebtoken_1.default.decode(token);
    }
    catch (error) {
        return null;
    }
};
exports.decodeToken = decodeToken;
