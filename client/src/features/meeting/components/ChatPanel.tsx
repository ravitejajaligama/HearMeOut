import React, { useRef, useEffect, useState, useMemo } from 'react';
import { Send, X, MessageCircle } from 'lucide-react';
import { meetingStore } from '@/stores/meetingStore';
import { authStore } from '@/stores/authStore';
import { ChatMessage } from '@/types';

interface ChatPanelProps {
  isOpen: boolean;
  onClose: () => void;
  socket: any;
  localParticipantId?: string | null;
  localParticipantName?: string;
}

/**
 * Chat panel component for real-time messaging
 */
export const ChatPanel: React.FC<ChatPanelProps> = ({
  isOpen,
  onClose,
  socket,
  localParticipantId,
  localParticipantName,
}) => {
  const messages = meetingStore((state) => state.chatMessages);
  const addChatMessage = meetingStore((state) => state.addChatMessage);
  const resetUnreadCount = meetingStore((state) => state.resetUnreadCount);
  const currentUser = authStore((state) => state.user);
  const currentUserIdFromStore = meetingStore((state) => state.currentUserId);
  const participants = meetingStore((state) => state.participants);
  const [inputMessage, setInputMessage] = useState('');
  const [selectedRecipient, setSelectedRecipient] = useState<'everyone' | string>('everyone');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Reset unread count when chat panel is opened
  useEffect(() => {
    if (isOpen) {
      resetUnreadCount();
    }
  }, [isOpen, resetUnreadCount]);

  const resolvedLocalParticipantName = useMemo(() => {
    const trimmedName = (localParticipantName || '').trim();
    if (trimmedName) {
      return trimmedName;
    }

    const socketId = localParticipantId || socket?.id || currentUserIdFromStore;
    if (socketId) {
      const participant = participants.find((p) => {
        const pAny = p as any;
        const pId = pAny.id || pAny.socketId;
        const pSocketId = pAny.socketId || pAny.id;
        return pId === socketId || pSocketId === socketId;
      });
      if (participant?.name) {
        return participant.name;
      }
    }

    return currentUser?.name || currentUser?.email?.split('@')[0] || 'You';
  }, [currentUser?.email, currentUser?.name, currentUserIdFromStore, localParticipantId, localParticipantName, participants, socket?.id]);

  const resolvedLocalParticipantId = useMemo(() => {
    return localParticipantId || socket?.id || currentUserIdFromStore || currentUser?.id || 'guest';
  }, [currentUser?.id, currentUserIdFromStore, localParticipantId, socket?.id]);

  const recipientOptions = useMemo(() => {
    const localId = resolvedLocalParticipantId;

    const uniqueParticipants = new Map<string, { id: string; name: string }>();

    participants.forEach((participant) => {
      const pAny = participant as any;
      const participantId = pAny.socketId || pAny.id;
      if (!participantId || participantId === localId) {
        return;
      }

      const participantName = (participant.name || '').trim() || 'Participant';
      if (!uniqueParticipants.has(participantId)) {
        uniqueParticipants.set(participantId, {
          id: participantId,
          name: participantName,
        });
      }
    });

    return Array.from(uniqueParticipants.values());
  }, [participants, resolvedLocalParticipantId]);

  useEffect(() => {
    if (selectedRecipient !== 'everyone') {
      const stillExists = recipientOptions.some((option) => option.id === selectedRecipient);
      if (!stillExists) {
        setSelectedRecipient('everyone');
      }
    }
  }, [recipientOptions, selectedRecipient]);

  const handleSendMessage = () => {
    if (!inputMessage.trim() || !socket) return;

    const trimmedMessage = inputMessage.trim();
    const senderId = resolvedLocalParticipantId || 'guest';
    const messageId = `${senderId}-${Date.now()}`;
    const timestamp = new Date().toISOString();

    const isPrivate = selectedRecipient !== 'everyone';
    const target = isPrivate
      ? recipientOptions.find((option) => option.id === selectedRecipient)
      : null;

    const message: ChatMessage = {
      id: messageId,
      senderId,
      senderName: resolvedLocalParticipantName,
      message: trimmedMessage,
      timestamp: new Date(timestamp),
      type: 'message',
      isPrivate,
      recipientId: target?.id || null,
      recipientName: target?.name || null,
    };

    socket.emit('chat:message', {
      id: messageId,
      message: trimmedMessage,
      senderName: resolvedLocalParticipantName,
      senderId,
      timestamp,
      targetSocketId: isPrivate ? target?.id : undefined,
      targetName: target?.name,
    });

    addChatMessage(message);
    setInputMessage('');
    if (isPrivate) {
      setSelectedRecipient('everyone');
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="w-96 bg-gray-900 border-l border-gray-800 flex flex-col h-full shadow-xl">
      {/* Header */}
      <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MessageCircle className="h-5 w-5 text-white" />
          <h3 className="text-white font-semibold">Chat</h3>
        </div>
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-white transition-colors p-1 rounded hover:bg-gray-800"
          aria-label="Close chat"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {messages.length === 0 ? (
          <div className="text-center text-gray-400 mt-8">
            <MessageCircle className="h-12 w-12 mx-auto mb-2 opacity-50" />
            <p>No messages yet</p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${
                msg.senderId === resolvedLocalParticipantId ? 'items-end' : 'items-start'
              }`}
            >
              <div
                className={`max-w-[80%] rounded-lg px-3 py-2 ${
                  msg.senderId === resolvedLocalParticipantId
                    ? 'bg-blue-600 text-white'
                    : msg.type === 'system'
                    ? 'bg-gray-600 text-gray-200 text-xs text-center mx-auto'
                    : 'bg-gray-700 text-gray-100'
                }`}
              >
                {msg.type === 'system' ? (
                  <p className="text-xs">{msg.message}</p>
                ) : (
                  <>
                    <p className="text-sm whitespace-pre-line">
                      {`[${msg.senderName || 'Unknown'}]: ${msg.message}`}
                    </p>
                    {msg.isPrivate && (
                      <p className="text-xs mt-1 italic">
                        {msg.senderId === resolvedLocalParticipantId
                          ? `(Private to ${msg.recipientName || 'Participant'})`
                          : `(Private from ${msg.senderName || 'Participant'})`}
                      </p>
                    )}
                    <p className="text-xs opacity-70 mt-1">
                      {new Date(msg.timestamp).toLocaleTimeString()}
                    </p>
                  </>
                )}
              </div>
            </div>
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="px-4 py-3 border-t border-gray-800">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <label htmlFor="chat-target" className="text-sm text-gray-300 whitespace-nowrap">
              Send To
            </label>
            <select
              id="chat-target"
              value={selectedRecipient}
              onChange={(e) => setSelectedRecipient(e.target.value as 'everyone' | string)}
              className="flex-1 bg-gray-700 text-white px-3 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="everyone">Everyone</option>
              {recipientOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              onKeyPress={handleKeyPress}
              placeholder="Type a message..."
              className="flex-1 bg-gray-700 text-white px-3 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              onClick={handleSendMessage}
              disabled={!inputMessage.trim()}
              className="bg-blue-600 text-white p-2 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              aria-label="Send message"
            >
              <Send className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ChatPanel;
