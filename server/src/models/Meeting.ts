import mongoose, { Document, Schema, Types } from 'mongoose';

// Session consent interface (per-participant consent for a meeting)
export interface ISessionConsent {
  transcriptAllowed: boolean;
  recordingAllowed: boolean;
  consentAt: Date;
  consentSource: string;
}

// Participant interface
export interface IParticipant {
  user?: Types.ObjectId; // Optional if guest
  name: string;
  role: 'host' | 'participant' | 'guest';
  muted: boolean;
  joinedAt: Date;
  leftAt: Date | null;
  consent?: ISessionConsent; // Per-session consent (overrides user defaults for this meeting)
}

// Log entry interface
export interface IMeetingLog {
  event: string;
  actor: string; // userId or name
  ts: Date;
  meta?: Record<string, any>;
}

// Meeting document interface
export interface IMeeting extends Document {
  meetingId: string;
  title: string;
  host: Types.ObjectId;
  isPublic: boolean;
  isActive: boolean;
  participants: IParticipant[];
  logs: IMeetingLog[];
  createdAt: Date;
  updatedAt: Date;
  
  // Helper methods
  addParticipant(participant: Partial<IParticipant>): IParticipant;
  removeParticipant(userIdOrName: string): boolean;
  updateParticipant(userIdOrName: string, updates: Partial<IParticipant>): boolean;
  addLog(event: string, actor: string, meta?: Record<string, any>): void;
  endMeeting(): void;
}

// Meeting schema definition
const participantSchema = new Schema<IParticipant>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: false, // Optional for guests
    },
    name: {
      type: String,
      required: true,
    },
    role: {
      type: String,
      enum: ['host', 'participant', 'guest'],
      required: true,
    },
    muted: {
      type: Boolean,
      default: false,
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
    leftAt: {
      type: Date,
      default: null,
    },
    consent: {
      transcriptAllowed: {
        type: Boolean,
        default: false,
      },
      recordingAllowed: {
        type: Boolean,
        default: false,
      },
      consentAt: {
        type: Date,
      },
      consentSource: {
        type: String,
        trim: true,
      },
    },
  },
  { _id: true }
);

const logSchema = new Schema<IMeetingLog>(
  {
    event: {
      type: String,
      required: true,
    },
    actor: {
      type: String,
      required: true,
    },
    ts: {
      type: Date,
      default: Date.now,
    },
    meta: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  { _id: true }
);

const meetingSchema = new Schema<IMeeting>(
  {
    meetingId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    host: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    isPublic: {
      type: Boolean,
      default: false,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    participants: [participantSchema],
    logs: [logSchema],
  },
  {
    timestamps: true,
  }
);

// Index for faster queries
meetingSchema.index({ meetingId: 1 });
meetingSchema.index({ host: 1 });
meetingSchema.index({ isActive: 1 });

// Helper method: Add participant
meetingSchema.methods.addParticipant = function (
  participant: Partial<IParticipant>
): IParticipant {
  const newParticipant: IParticipant = {
    name: participant.name || 'Guest',
    role: participant.role || 'guest',
    muted: participant.muted ?? false,
    joinedAt: new Date(),
    leftAt: null,
    ...(participant.user && { user: participant.user }),
  };

  // Check if participant already exists (by user ID or name)
  const existingIndex = this.participants.findIndex(
    (p: IParticipant) =>
      (participant.user && p.user && p.user.toString() === participant.user.toString()) ||
      p.name === newParticipant.name
  );

  if (existingIndex >= 0) {
    // Update existing participant
    this.participants[existingIndex] = {
      ...this.participants[existingIndex],
      ...newParticipant,
      joinedAt: this.participants[existingIndex].joinedAt,
    };
    return this.participants[existingIndex];
  } else {
    // Add new participant
    this.participants.push(newParticipant);
    return this.participants[this.participants.length - 1];
  }
};

// Helper method: Remove participant
meetingSchema.methods.removeParticipant = function (
  userIdOrName: string
): boolean {
  const index = this.participants.findIndex(
    (p: IParticipant) =>
      (p.user && p.user.toString() === userIdOrName) ||
      p.name === userIdOrName
  );

  if (index >= 0) {
    this.participants[index].leftAt = new Date();
    return true;
  }
  return false;
};

// Helper method: Update participant
meetingSchema.methods.updateParticipant = function (
  userIdOrName: string,
  updates: Partial<IParticipant>
): boolean {
  const participant = this.participants.find(
    (p: IParticipant) =>
      (p.user && p.user.toString() === userIdOrName) ||
      p.name === userIdOrName
  );

  if (participant) {
    Object.assign(participant, updates);
    return true;
  }
  return false;
};

// Helper method: Add log entry
meetingSchema.methods.addLog = function (
  event: string,
  actor: string,
  meta?: Record<string, any>
): void {
  this.logs.push({
    event,
    actor,
    ts: new Date(),
    meta: meta || {},
  });
};

// Helper method: End meeting
meetingSchema.methods.endMeeting = function (): void {
  this.isActive = false;
  const now = new Date();
  this.participants.forEach((p: IParticipant) => {
    if (!p.leftAt) {
      p.leftAt = now;
    }
  });
  this.addLog('meeting_ended', 'system', { endedAt: now });
};

// Create and export the Meeting model
const Meeting = mongoose.model<IMeeting>('Meeting', meetingSchema);

export default Meeting;

