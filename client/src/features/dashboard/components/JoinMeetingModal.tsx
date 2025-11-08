import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useTranslation } from 'react-i18next';
import { Modal, Input, Button } from '../../../components/ui';
import { announceToScreenReader } from '../../../utils/accessibility';

const joinMeetingSchema = z.object({
  meetingId: z
    .string()
    .min(10, 'Meeting ID must be 10 characters')
    .max(10, 'Meeting ID must be 10 characters')
    .regex(/^[a-zA-Z0-9]+$/, 'Meeting ID can only contain letters and numbers'),
});

type JoinMeetingFormData = z.infer<typeof joinMeetingSchema>;

interface JoinMeetingModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const JoinMeetingModal: React.FC<JoinMeetingModalProps> = ({ isOpen, onClose }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<JoinMeetingFormData>({
    resolver: zodResolver(joinMeetingSchema),
  });

  // Clear error when modal opens/closes
  React.useEffect(() => {
    if (isOpen) {
      setSubmitError(null);
      reset({ meetingId: '' });
    }
  }, [isOpen, reset]);

  const onSubmit = async (data: JoinMeetingFormData) => {
    setSubmitError(null);
    try {
      // Navigate to the meeting room - it will handle joining via API
      const meetingId = data.meetingId.trim().toUpperCase();
      navigate(`/meet/${meetingId}`);
      announceToScreenReader(t('meeting.joining', { defaultValue: 'Joining meeting' }));
      onClose();
    } catch (error: any) {
      console.error('Failed to join meeting:', error);
      
      let errorMessage = t('errors.generic', { defaultValue: 'Failed to join meeting' });
      
      if (error?.error) {
        errorMessage = error.error;
      } else if (error?.message) {
        errorMessage = error.message;
      } else if (error?.response?.data?.error) {
        errorMessage = error.response.data.error;
      }
      
      setSubmitError(errorMessage);
      announceToScreenReader(errorMessage, 'assertive');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('meeting.join', { defaultValue: 'Join Meeting' })}
      size="md"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Input
          label={t('meeting.meetingId', { defaultValue: 'Meeting ID' })}
          placeholder={t('meeting.enterMeetingId', { defaultValue: 'Enter meeting ID' })}
          error={errors.meetingId?.message}
          {...register('meetingId')}
          required
          aria-required="true"
          autoFocus
          autoComplete="off"
          maxLength={10}
          className="uppercase"
          onChange={(e) => {
            // Auto-uppercase and limit length
            const value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
            e.target.value = value;
            register('meetingId').onChange(e);
          }}
        />

        <p className="text-sm text-gray-600">
          {t('meeting.meetingIdHelp', {
            defaultValue: 'Enter the 10-character meeting ID provided by the host',
          })}
        </p>

        {submitError && (
          <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-lg" role="alert">
            <p className="font-medium">{submitError}</p>
          </div>
        )}

        <div className="flex items-center justify-end gap-3">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" isLoading={isSubmitting}>
            {t('meeting.join', { defaultValue: 'Join Meeting' })}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

export default JoinMeetingModal;

