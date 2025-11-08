import mongoose, { Document, Schema, Types } from 'mongoose';
import config from '../config';

// User consent interface
export interface IUserConsent {
  transcriptAllowed: boolean;
  recordingAllowed: boolean;
  shareTranscripts: 'none' | 'host-only' | 'organization' | 'public';
  consentGivenAt: Date | null;
  consentSource?: string;
}

// Session consent interface (embedded in Meeting participants)
export interface ISessionConsent {
  transcriptAllowed: boolean;
  recordingAllowed: boolean;
  consentAt: Date;
  consentSource: string;
}

// Consent document interface
export interface IConsent extends Document {
  user: Types.ObjectId;
  transcriptAllowed: boolean;
  recordingAllowed: boolean;
  shareTranscripts: 'none' | 'host-only' | 'organization' | 'public';
  consentGivenAt: Date | null;
  consentSource?: string;
  createdAt: Date;
  updatedAt: Date;
}

// Consent schema definition
const consentSchema = new Schema<IConsent>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    transcriptAllowed: {
      type: Boolean,
      default: false,
    },
    recordingAllowed: {
      type: Boolean,
      default: false,
    },
    shareTranscripts: {
      type: String,
      enum: ['none', 'host-only', 'organization', 'public'],
      default: 'host-only',
    },
    consentGivenAt: {
      type: Date,
      default: null,
    },
    consentSource: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// Index for quick user lookup
consentSchema.index({ user: 1 });

const Consent = mongoose.model<IConsent>('Consent', consentSchema);

export default Consent;

