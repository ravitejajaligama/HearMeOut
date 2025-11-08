import dotenv from 'dotenv';

// Load environment variables from .env file
dotenv.config();

interface Config {
  port: number;
  nodeEnv: string;
  mongoUri: string;
  jwt: {
    secret: string;
    expiresIn: string;
  };
  bcrypt: {
    saltRounds: number;
  };
  meeting: {
    idAlphabet: string;
    idLength: number;
    joinTokenSecret: string;
    joinTokenExpiresIn: string;
  };
  consent: {
    auditRetentionDays: number;
  };
}

const config: Config = {
  port: parseInt(process.env.PORT || '4000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  mongoUri: process.env.MONGO_URI || 'mongodb://localhost:27017/hearmeout',
  jwt: {
    secret: process.env.JWT_SECRET || 'your-secret-key-change-in-production',
    expiresIn: process.env.JWT_EXPIRES_IN || '1h',
  },
  bcrypt: {
    saltRounds: parseInt(process.env.BCRYPT_SALT_ROUNDS || '10', 10),
  },
  meeting: {
    idAlphabet: process.env.MEETING_ID_ALPHABET || '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
    idLength: parseInt(process.env.MEETING_ID_LENGTH || '10', 10),
    joinTokenSecret: process.env.MEETING_JOIN_TOKEN_SECRET || process.env.JWT_SECRET || 'meeting-join-token-secret',
    joinTokenExpiresIn: process.env.MEETING_JOIN_TOKEN_EXPIRES_IN || '5m',
  },
  consent: {
    auditRetentionDays: parseInt(process.env.CONSENT_AUDIT_RETENTION_DAYS || '365', 10),
  },
};

// Validate required environment variables in production
if (config.nodeEnv === 'production') {
  const requiredEnvVars = ['MONGO_URI', 'JWT_SECRET'];
  const missingEnvVars = requiredEnvVars.filter((envVar) => !process.env[envVar]);
  
  if (missingEnvVars.length > 0) {
    throw new Error(`Missing required environment variables: ${missingEnvVars.join(', ')}`);
  }
}

export default config;

