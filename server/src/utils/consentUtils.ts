import mongoose from 'mongoose';
import Consent from '../models/Consent';
import Meeting, { IParticipant } from '../models/Meeting';
import AuditLog from '../models/AuditLog';

/**
 * Get user consent defaults
 */
export async function getUserConsent(userId: mongoose.Types.ObjectId): Promise<any> {
  let consent = await Consent.findOne({ user: userId });
  
  // Create default consent if doesn't exist
  if (!consent) {
    consent = await Consent.create({
      user: userId,
      transcriptAllowed: false,
      recordingAllowed: false,
      shareTranscripts: 'host-only',
      consentGivenAt: null,
    });
  }
  
  return {
    transcriptAllowed: consent.transcriptAllowed,
    recordingAllowed: consent.recordingAllowed,
    shareTranscripts: consent.shareTranscripts,
    consentGivenAt: consent.consentGivenAt,
    consentSource: consent.consentSource,
  };
}

/**
 * Get session consent for a participant in a meeting
 */
export function getSessionConsent(participant: IParticipant): any | null {
  return participant.consent || null;
}

/**
 * Check if meeting can be recorded
 * Returns: { allowed: boolean, nonConsenting: IParticipant[] }
 */
export async function canRecordMeeting(
  meetingId: string,
  actorId?: mongoose.Types.ObjectId | string
): Promise<{ allowed: boolean; nonConsenting: any[] }> {
  const meeting = await Meeting.findOne({ meetingId });
  if (!meeting || !meeting.isActive) {
    return { allowed: false, nonConsenting: [] };
  }

  const nonConsenting: any[] = [];

  for (const participant of meeting.participants) {
    if (participant.leftAt) continue; // Skip participants who left

    let hasConsent = false;

    // Check session-level consent first (explicit per-meeting consent)
    if (participant.consent) {
      hasConsent = participant.consent.recordingAllowed === true;
    }

    // If no session consent, check user-level defaults
    if (!hasConsent && participant.user) {
      const userConsent = await Consent.findOne({ user: participant.user });
      hasConsent = userConsent?.recordingAllowed === true;
    }

    if (!hasConsent) {
      nonConsenting.push({
        userId: participant.user?.toString() || null,
        name: participant.name,
        role: participant.role,
      });
    }
  }

  const allowed = nonConsenting.length === 0;

  // Log the check
  await AuditLog.create({
    actor: actorId || 'system',
    meetingId,
    action: allowed ? 'recording_check_passed' : 'recording_check_failed',
    details: {
      allowed,
      nonConsenting: nonConsenting.map(p => ({ name: p.name, userId: p.userId })),
    },
    ts: new Date(),
  });

  return { allowed, nonConsenting };
}

/**
 * Check if meeting can be transcribed
 * Returns: { allowed: boolean, nonConsenting: IParticipant[] }
 */
export async function canTranscribeMeeting(
  meetingId: string,
  actorId?: mongoose.Types.ObjectId | string
): Promise<{ allowed: boolean; nonConsenting: any[] }> {
  const meeting = await Meeting.findOne({ meetingId });
  if (!meeting || !meeting.isActive) {
    return { allowed: false, nonConsenting: [] };
  }

  const nonConsenting: any[] = [];

  for (const participant of meeting.participants) {
    if (participant.leftAt) continue; // Skip participants who left

    let hasConsent = false;

    // Check session-level consent first
    if (participant.consent) {
      hasConsent = participant.consent.transcriptAllowed === true;
    }

    // If no session consent, check user-level defaults
    if (!hasConsent && participant.user) {
      const userConsent = await Consent.findOne({ user: participant.user });
      hasConsent = userConsent?.transcriptAllowed === true;
    }

    if (!hasConsent) {
      nonConsenting.push({
        userId: participant.user?.toString() || null,
        name: participant.name,
        role: participant.role,
      });
    }
  }

  const allowed = nonConsenting.length === 0;

  // Log the check
  await AuditLog.create({
    actor: actorId || 'system',
    meetingId,
    action: allowed ? 'transcript_check_passed' : 'transcript_check_failed',
    details: {
      allowed,
      nonConsenting: nonConsenting.map(p => ({ name: p.name, userId: p.userId })),
    },
    ts: new Date(),
  });

  return { allowed, nonConsenting };
}

/**
 * Check if user can access transcript based on shareTranscripts settings
 */
export async function canAccessTranscript(
  transcriptId: string,
  meetingId: string,
  requesterId: mongoose.Types.ObjectId,
  participantList?: IParticipant[]
): Promise<{ allowed: boolean; reason?: string }> {
  const meeting = await Meeting.findOne({ meetingId });
  if (!meeting) {
    return { allowed: false, reason: 'Meeting not found' };
  }

  // Get participants if not provided
  const participants = participantList || meeting.participants;

  // Check if requester is host
  const isHost = meeting.host.toString() === requesterId.toString();
  
  // Check if requester is a participant
  const isParticipant = participants.some(
    (p) => p.user && p.user.toString() === requesterId.toString()
  );

  if (isParticipant) {
    // Participant can always access their own transcripts
    return { allowed: true };
  }

  if (isHost) {
    // Host can access if any participant allows "host-only" or more permissive
    let hasHostAccess = false;
    for (const p of participants) {
      if (!p.user) continue;
      const consent = await Consent.findOne({ user: p.user });
      if (consent && ['host-only', 'organization', 'public'].includes(consent.shareTranscripts)) {
        hasHostAccess = true;
        break;
      }
    }
    
    if (hasHostAccess) {
      return { allowed: true };
    }
  }

  // Check for organization/public access (simplified - would need org membership check)
  // For now, only host and participants can access
  
  return { allowed: false, reason: 'Insufficient permissions' };
}

