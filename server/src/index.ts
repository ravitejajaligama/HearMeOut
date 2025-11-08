import mongoose from 'mongoose';
import https from 'https';
import fs from 'fs';
import path from 'path';
import os from 'os';
import app from './app';
import config from './config';
import { initializeSignaling } from './sockets/signaling';

/**
 * Connect to MongoDB
 */
const connectDB = async (): Promise<void> => {
  try {
    await mongoose.connect(config.mongoUri);
    console.log('✓ MongoDB connected successfully');
    console.log(`  Database: ${mongoose.connection.name}`);
  } catch (error) {
    console.error('✗ MongoDB connection error:', error);
    process.exit(1);
  }
};

/**
 * Graceful shutdown handler
 */
const gracefulShutdown = async (signal: string): Promise<void> => {
  console.log(`\n${signal} received. Starting graceful shutdown...`);
  
  try {
    await mongoose.connection.close();
    console.log('✓ MongoDB connection closed');
    process.exit(0);
  } catch (error) {
    console.error('✗ Error during shutdown:', error);
    process.exit(1);
  }
};

/**
 * Start the server
 */
const startServer = async (): Promise<void> => {
  try {
    // Connect to database
    await connectDB();

    // Check for SSL certificates
    const certDirectory = path.resolve(__dirname, '../../certs');
    const certPath = path.join(certDirectory, 'localhost.pem');
    const keyPath = path.join(certDirectory, 'localhost-key.pem');

    if (!fs.existsSync(certPath) || !fs.existsSync(keyPath)) {
      throw new Error(
        `HTTPS certificates not found. Expected to find:\n` +
          `  - ${keyPath}\n` +
          `  - ${certPath}\n` +
          `Generate them with mkcert or the project certificate script before starting the server.`
      );
    }

    // Create HTTPS server
    const options = {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath),
    };
    const server = https.createServer(options, app);
    console.log('✓ HTTPS enabled');

    // Initialize Socket.IO signaling
    const io = initializeSignaling(server);
    // Attach Socket.IO instance to app for health checks
    (app as any).io = io;
    console.log('✓ Socket.IO signaling initialized');

    // Start server - listen on all interfaces (0.0.0.0) to allow connections from other devices
    server.listen(config.port, '0.0.0.0', () => {
      const protocol = 'https';
      const wsProtocol = 'wss';

      // Get network IP addresses
      const interfaces = os.networkInterfaces();
      const addresses: string[] = [];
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
      console.log(`  Environment: ${config.nodeEnv}`);
      console.log(`  Port: ${config.port}`);
      console.log(`  Protocol: ${protocol.toUpperCase()}`);
      console.log(`  Local: ${protocol}://localhost:${config.port}`);
      if (addresses.length > 0) {
        console.log(`  Network: ${protocol}://${addresses[0]}:${config.port}`);
      }
      console.log(`  Health: ${protocol}://localhost:${config.port}/health`);
      console.log(`  WebSocket: ${wsProtocol}://localhost:${config.port}`);
      if (addresses.length > 0) {
        console.log(`  WebSocket (Network): ${wsProtocol}://${addresses[0]}:${config.port}`);
      }
      console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`);
    });

    // Handle graceful shutdown
    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));

  } catch (error) {
    console.error('✗ Failed to start server:', error);
    process.exit(1);
  }
};

// Start the application
startServer();
