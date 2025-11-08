"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importDefault(require("mongoose"));
const https_1 = __importDefault(require("https"));
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const os_1 = __importDefault(require("os"));
const app_1 = __importDefault(require("./app"));
const config_1 = __importDefault(require("./config"));
const signaling_1 = require("./sockets/signaling");
/**
 * Connect to MongoDB
 */
const connectDB = async () => {
    try {
        await mongoose_1.default.connect(config_1.default.mongoUri);
        console.log('✓ MongoDB connected successfully');
        console.log(`  Database: ${mongoose_1.default.connection.name}`);
    }
    catch (error) {
        console.error('✗ MongoDB connection error:', error);
        process.exit(1);
    }
};
/**
 * Graceful shutdown handler
 */
const gracefulShutdown = async (signal) => {
    console.log(`\n${signal} received. Starting graceful shutdown...`);
    try {
        await mongoose_1.default.connection.close();
        console.log('✓ MongoDB connection closed');
        process.exit(0);
    }
    catch (error) {
        console.error('✗ Error during shutdown:', error);
        process.exit(1);
    }
};
/**
 * Start the server
 */
const startServer = async () => {
    try {
        // Connect to database
        await connectDB();
        // Check for SSL certificates
        const certDirectory = path_1.default.resolve(__dirname, '../../certs');
        const certPath = path_1.default.join(certDirectory, 'localhost.pem');
        const keyPath = path_1.default.join(certDirectory, 'localhost-key.pem');
        if (!fs_1.default.existsSync(certPath) || !fs_1.default.existsSync(keyPath)) {
            throw new Error(`HTTPS certificates not found. Expected to find:\n` +
                `  - ${keyPath}\n` +
                `  - ${certPath}\n` +
                `Generate them with mkcert or the project certificate script before starting the server.`);
        }
        // Create HTTPS server
        const options = {
            key: fs_1.default.readFileSync(keyPath),
            cert: fs_1.default.readFileSync(certPath),
        };
        const server = https_1.default.createServer(options, app_1.default);
        console.log('✓ HTTPS enabled');
        // Initialize Socket.IO signaling
        const io = (0, signaling_1.initializeSignaling)(server);
        // Attach Socket.IO instance to app for health checks
        app_1.default.io = io;
        console.log('✓ Socket.IO signaling initialized');
        // Start server - listen on all interfaces (0.0.0.0) to allow connections from other devices
        server.listen(config_1.default.port, '0.0.0.0', () => {
            const protocol = 'https';
            const wsProtocol = 'wss';
            // Get network IP addresses
            const interfaces = os_1.default.networkInterfaces();
            const addresses = [];
            for (const name of Object.keys(interfaces)) {
                for (const iface of interfaces[name] || []) {
                    if (iface.family === 'IPv4' && !iface.internal) {
                        addresses.push(iface.address);
                    }
                }
            }
            console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
            console.log(`🚀 HearMeOut Server`);
            console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
            console.log(`  Environment: ${config_1.default.nodeEnv}`);
            console.log(`  Port: ${config_1.default.port}`);
            console.log(`  Protocol: ${protocol.toUpperCase()}`);
            console.log(`  Local: ${protocol}://localhost:${config_1.default.port}`);
            if (addresses.length > 0) {
                console.log(`  Network: ${protocol}://${addresses[0]}:${config_1.default.port}`);
            }
            console.log(`  Health: ${protocol}://localhost:${config_1.default.port}/health`);
            console.log(`  WebSocket: ${wsProtocol}://localhost:${config_1.default.port}`);
            if (addresses.length > 0) {
                console.log(`  WebSocket (Network): ${wsProtocol}://${addresses[0]}:${config_1.default.port}`);
            }
            console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`);
        });
        // Handle graceful shutdown
        process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
        process.on('SIGINT', () => gracefulShutdown('SIGINT'));
    }
    catch (error) {
        console.error('✗ Failed to start server:', error);
        process.exit(1);
    }
};
// Start the application
startServer();
