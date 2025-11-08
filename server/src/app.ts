import express, { Application, Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import authRoutes from './routes/auth';
import userRoutes from './routes/user';
import meetingRoutes from './routes/meetings';
import consentRoutes from './routes/consent';

// Create Express app
const app: Application = express();

// Security middleware - helmet sets various HTTP headers for security
app.use(helmet());

// CORS middleware - allow cross-origin requests
const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
  : [];
const corsOrigins = allowedOrigins.length > 0 ? allowedOrigins : ['https://localhost:5173'];

app.use(cors({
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
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Request logging middleware (development only)
if (process.env.NODE_ENV !== 'production') {
  app.use((req: Request, res: Response, next: NextFunction) => {
    console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
    next();
  });
}

// Store Socket.IO instance (set by index.ts)
declare global {
  namespace Express {
    interface Application {
      io?: any; // Socket.IO server instance
    }
  }
}

// Health check endpoint
app.get('/health', async (req: Request, res: Response) => {
  const mongoose = require('mongoose');
  
  // Check database connection
  let dbStatus = 'error';
  try {
    if (mongoose.connection.readyState === 1) {
      // Ping database
      await mongoose.connection.db.admin().ping();
      dbStatus = 'ok';
    } else {
      dbStatus = 'disconnected';
    }
  } catch (error) {
    dbStatus = 'error';
  }

  // Check Socket.IO status
  let socketStatus = 'disabled';
  if ((app as any).io) {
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
app.use(['/api/auth', '/auth'], authRoutes);
app.use(['/api/user', '/user'], userRoutes);
app.use(['/api/meetings', '/meetings'], meetingRoutes);
app.use(['/api/consent', '/consent'], consentRoutes);

// 404 handler for undefined routes
app.use((req: Request, res: Response) => {
  res.status(404).json({
    error: 'Route not found',
    path: req.path,
  });
});

// Global error handler
app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  console.error('Global error handler:', err);

  // Default error response
  const statusCode = (err as any).statusCode || 500;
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

export default app;

