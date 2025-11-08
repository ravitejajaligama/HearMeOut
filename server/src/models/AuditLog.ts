import mongoose, { Document, Schema, Types } from 'mongoose';
import config from '../config';

// Audit log document interface
export interface IAuditLog extends Document {
  actor: Types.ObjectId | string; // User ID or guest name/email
  actorIp?: string;
  meetingId?: string;
  action: string; // e.g., "consent_granted", "consent_revoked", "transcript_access_attempt", "recording_started", "transcript_exported"
  target?: {
    type: string;
    id: string;
  };
  details: Record<string, any>; // Free-form metadata
  ts: Date;
}

// Audit log schema definition
const auditLogSchema = new Schema<IAuditLog>(
  {
    actor: {
      type: Schema.Types.Mixed, // Can be ObjectId or String
      required: true,
    },
    actorIp: {
      type: String,
      trim: true,
    },
    meetingId: {
      type: String,
      trim: true,
      index: true,
    },
    action: {
      type: String,
      required: true,
      index: true,
    },
    target: {
      type: {
        type: String,
        required: false,
      },
      id: {
        type: String,
        required: false,
      },
    },
    details: {
      type: Schema.Types.Mixed,
      default: {},
    },
    ts: {
      type: Date,
      default: Date.now,
      required: true,
      index: true,
    },
  },
  {
    timestamps: false, // We use ts field instead
  }
);

// Indexes for efficient querying
auditLogSchema.index({ ts: 1 });
auditLogSchema.index({ actor: 1, ts: -1 });
auditLogSchema.index({ meetingId: 1, ts: -1 });
auditLogSchema.index({ action: 1, ts: -1 });

// TTL index for automatic deletion if retention days is set
const retentionDays = parseInt(process.env.CONSENT_AUDIT_RETENTION_DAYS || '0', 10);
if (retentionDays > 0) {
  // TTL index in seconds (retentionDays * 24 * 60 * 60)
  auditLogSchema.index(
    { ts: 1 },
    {
      expireAfterSeconds: retentionDays * 24 * 60 * 60,
      name: 'auditLogTTL',
    }
  );
}

const AuditLog = mongoose.model<IAuditLog>('AuditLog', auditLogSchema);

export default AuditLog;

