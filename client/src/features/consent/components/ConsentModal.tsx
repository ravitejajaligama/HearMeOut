import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Toggle } from '../../../components/ui';
import { consentStore } from '../../../stores/consentStore';
import * as consentApi from '../../../api/consent';
import { announceToScreenReader } from '../../../utils/accessibility';

interface ConsentModalProps {
  isOpen: boolean;
  onClose: () => void;
  meetingId: string;
}

const ConsentModal: React.FC<ConsentModalProps> = ({ isOpen, onClose, meetingId }) => {
  const { t } = useTranslation();
  const [transcriptAllowed, setTranscriptAllowed] = useState(false);
  const [recordingAllowed, setRecordingAllowed] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && meetingId) {
      loadConsent();
    }
  }, [isOpen, meetingId]);

  const loadConsent = async () => {
    try {
      const response = await consentApi.getConsent(meetingId);
      // Handle both response.consent and direct response formats
      const consent = response?.consent || response;
      if (consent) {
        setTranscriptAllowed(consent.transcriptAllowed || false);
        setRecordingAllowed(consent.recordingAllowed || false);
      } else {
        // Default to false if no consent data
        setTranscriptAllowed(false);
        setRecordingAllowed(false);
      }
    } catch (err) {
      console.error('Failed to load consent:', err);
      // Default to false on error to allow user to set preferences
      setTranscriptAllowed(false);
      setRecordingAllowed(false);
    }
  };

  const handleSave = async () => {
    setIsLoading(true);
    setError(null);

    try {
      await consentApi.setSessionConsent({
        meetingId,
        transcriptAllowed,
        recordingAllowed,
        consentSource: 'user_initiated',
      });

      consentStore.getState().setSessionConsent({
        transcriptAllowed,
        recordingAllowed,
      });

      announceToScreenReader(t('consent.updateSuccess'));
      onClose();
    } catch (err) {
      setError('Failed to update consent');
      announceToScreenReader('Failed to save consent', 'assertive');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeny = () => {
    setTranscriptAllowed(false);
    setRecordingAllowed(false);
    handleSave();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('consent.title')}
      size="md"
      ariaLabelledBy="consent-modal-title"
      showCloseButton={false}
    >
      <div className="space-y-6">
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
          <p className="text-sm text-blue-900">
            {t('consent.transcriptMessage', {
              defaultValue: 'I consent to having my speech and signs transcribed during this meeting.',
            })}
          </p>
        </div>

        {/* Transcript Consent */}
        <Toggle
          checked={transcriptAllowed}
          onChange={setTranscriptAllowed}
          label={t('consent.transcriptAllowed')}
          description={t('consent.transcriptMessage')}
          ariaLabel={t('consent.transcriptAllowed')}
        />

        {/* Recording Consent */}
        <Toggle
          checked={recordingAllowed}
          onChange={setRecordingAllowed}
          label={t('consent.recordingAllowed')}
          description={t('consent.recordingMessage')}
          ariaLabel={t('consent.recordingAllowed')}
        />

        {/* Error Display */}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-600" role="alert">
            {error}
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center justify-between gap-3 border-t border-gray-200 pt-4">
          <button
            type="button"
            onClick={handleDeny}
            disabled={isLoading}
            className="px-4 py-2 text-red-600 hover:text-red-700 transition-colors"
          >
            {t('consent.denyConsent')}
          </button>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary"
              disabled={isLoading}
            >
              {t('common.close')}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isLoading}
              className="btn-primary"
            >
              {isLoading ? t('common.loading', { defaultValue: 'Saving...' }) : t('consent.giveConsent')}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default ConsentModal;

