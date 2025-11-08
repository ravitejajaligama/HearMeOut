import React, { useMemo } from 'react';
import { Users, X } from 'lucide-react';
import { Participant } from '@/types';

interface ParticipantsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  participants: Participant[];
  localParticipantId?: string | null;
}

const sanitizeName = (name?: string) => {
  const trimmed = (name || '').trim();
  if (!trimmed) {
    return 'Participant';
  }

  if (
    trimmed.startsWith('Participant ') ||
    trimmed.startsWith('Host ') ||
    trimmed.startsWith('User-') ||
    trimmed.toLowerCase() === 'participant' ||
    trimmed.toLowerCase() === 'host'
  ) {
    return trimmed;
  }

  return trimmed;
};

export const ParticipantsPanel: React.FC<ParticipantsPanelProps> = ({
  isOpen,
  onClose,
  participants,
  localParticipantId,
}) => {
  const sortedParticipants = useMemo(() => {
    return [...participants]
      .map((participant) => ({
        ...participant,
        displayName: sanitizeName(participant.name),
        joinedAtValue: participant.joinedAt ? new Date(participant.joinedAt).getTime() : 0,
      }))
      .sort((a, b) => a.joinedAtValue - b.joinedAtValue);
  }, [participants]);

  if (!isOpen) return null;

  return (
    <div className="w-96 bg-gray-900 border-l border-gray-800 flex flex-col h-full shadow-xl">
      <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-white" />
          <h3 className="text-white font-semibold">Participants</h3>
          <span className="ml-2 text-xs text-gray-400">{sortedParticipants.length}</span>
        </div>
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-white transition-colors p-1 rounded hover:bg-gray-800"
          aria-label="Close participants"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        {sortedParticipants.length === 0 ? (
          <div className="text-center text-gray-400 mt-8">
            <Users className="h-12 w-12 mx-auto mb-2 opacity-50" />
            <p>No participants yet</p>
          </div>
        ) : (
          <ul className="space-y-2">
            {sortedParticipants.map((participant) => {
              const participantId = (participant as any).socketId || participant.id;
              const isLocal =
                participantId && localParticipantId
                  ? participantId === localParticipantId
                  : false;

              return (
                <li
                  key={participantId || participant.displayName}
                  className={`flex items-center justify-between rounded-lg border border-gray-800 px-3 py-2 bg-gray-800/60 text-sm text-gray-100 ${
                    isLocal ? 'border-blue-500 bg-blue-500/10' : ''
                  }`}
                >
                  <span className="truncate" title={participant.displayName}>
                    {participant.displayName}
                  </span>
                  <span className="text-xs text-gray-400">
                    {isLocal ? 'You' : participant.role ? participant.role.charAt(0).toUpperCase() + participant.role.slice(1) : ''}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};

export default ParticipantsPanel;

