"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const helmet_1 = __importDefault(require("helmet"));
const cors_1 = __importDefault(require("cors"));
const auth_1 = __importDefault(require("./routes/auth"));
const user_1 = __importDefault(require("./routes/user"));
const meetings_1 = __importDefault(require("./routes/meetings"));
const consent_1 = __importDefault(require("./routes/consent"));
// Create Express app
const app = (0, express_1.default)();
// Security middleware - helmet sets various HTTP headers for security
app.use((0, helmet_1.default)());
// CORS middleware - allow cross-origin requests
const allowedOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
    : [];
const corsOrigins = allowedOrigins.length > 0 ? allowedOrigins : ['https://localhost:5173'];
app.use((0, cors_1.default)({
    origin: (origin, callback) => {
        if (!origin) {
            return callback(null, true);
        }
        if (corsOrigins.includes(origin)) {
            return callback(null, origin);
        }
        return callback(new Error(`Not allowed by CORS: ${origin}`));
    },
    credentials: true,
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Requested-With'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    exposedHeaders: ['Authorization'],
}));
// Body parser middleware
app.use(express_1.default.json());
app.use(express_1.default.urlencoded({ extended: true }));
// Request logging middleware (development only)
if (process.env.NODE_ENV !== 'production') {
    app.use((req, res, next) => {
        console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
        next();
    });
}
// Health check endpoint
app.get('/health', async (req, res) => {
    const mongoose = require('mongoose');
    // Check database connection
    let dbStatus = 'error';
    try {
        if (mongoose.connection.readyState === 1) {
            // Ping database
            await mongoose.connection.db.admin().ping();
            dbStatus = 'ok';
        }
        else {
            dbStatus = 'disconnected';
        }
    }
    catch (error) {
        dbStatus = 'error';
    }
    // Check Socket.IO status
    let socketStatus = 'disabled';
    if (app.io) {
        socketStatus = 'ok';
    }
    res.status(200).json({
        ok: dbStatus === 'ok' && (socketStatus === 'ok' || socketStatus === 'disabled'),
        services: {
            db: dbStatus,
            sockets: socketStatus,
        },
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
    });
});
// API Routes
app.use(['/api/auth', '/auth'], auth_1.default);
app.use(['/api/user', '/user'], user_1.default);
app.use(['/api/meetings', '/meetings'], meetings_1.default);
app.use(['/api/consent', '/consent'], consent_1.default);
// 404 handler for undefined routes
app.use((req, res) => {
    res.status(404).json({
        error: 'Route not found',
        path: req.path,
    });
});
// Global error handler
app.use((err, req, res, next) => {
    console.error('Global error handler:', err);
    // Default error response
    const statusCode = err.statusCode || 500;
    const message = err.message || 'Internal server error';
    res.status(statusCode).json({
        error: message,
        ...(process.env.NODE_ENV !== 'production' && { stack: err.stack }),
    });
});
/**
 * Rate limiting can be added here for production:
 *
 * Install: npm install express-rate-limit
 *
 * import rateLimit from 'express-rate-limit';
 *
 * const authLimiter = rateLimit({
 *   windowMs: 15 * 60 * 1000, // 15 minutes
 *   max: 5, // 5 requests per window
 *   message: 'Too many authentication attempts, please try again later',
 *   standardHeaders: true,
 *   legacyHeaders: false,
 * });
 *
 * Apply to auth routes:
 * app.use('/auth/login', authLimiter);
 * app.use('/auth/register', authLimiter);
 */
exports.default = app;
