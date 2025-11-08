import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useTranslation } from 'react-i18next';
import { Modal, Input, Button } from '../../../components/ui';
import * as meetingsApi from '../../../api/meetings';
import { meetingStore } from '../../../stores/meetingStore';
import { authStore } from '../../../stores/authStore';
import { uiStore } from '../../../stores/uiStore';
import { announceToScreenReader } from '../../../utils/accessibility';

const createMeetingSchema = z.object({
  title: z.string().min(1, 'Title is required').max(200, 'Title must be less than 200 characters'),
});

type CreateMeetingFormData = z.infer<typeof createMeetingSchema>;

interface CreateMeetingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

const CreateMeetingModal: React.FC<CreateMeetingModalProps> = ({ isOpen, onClose, onSuccess }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const setCurrentMeeting = meetingStore((state) => state.setCurrentMeeting);
  const token = authStore((state) => state.token); // Use hook to get token reactively
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateMeetingFormData>({
    resolver: zodResolver(createMeetingSchema),
    defaultValues: {
      title: '',
    },
  });

  // Clear error when modal opens/closes
  React.useEffect(() => {
    if (isOpen) {
      setSubmitError(null);
      reset({ title: '' });
    }
  }, [isOpen, reset]);

  const onSubmit = async (data: CreateMeetingFormData) => {
    setSubmitError(null);
    try {
      // Debug: Log token status
      if (import.meta.env.DEV) {
        console.log('CreateMeeting - Token status:', {
          tokenFromHook: !!token,
          tokenFromStore: !!authStore.getState().token,
          localStorageCheck: (() => {
            try {
              const stored = localStorage.getItem('auth-storage');
              if (stored) {
                const parsed = JSON.parse(stored);
                return {
                  hasState: !!parsed?.state,
                  hasToken: !!parsed?.state?.token,
                  structure: Object.keys(parsed),
                };
              }
              return null;
            } catch {
              return null;
            }
          })(),
        });
      }
      
      // Note: API client will handle token injection from store or localStorage
      // If token is missing, the API will return 401 and we'll handle it in the catch block
      // All meetings are public by default (isPublic: true)
      const response = await meetingsApi.createMeeting({ ...data, isPublic: true });
      announceToScreenReader(t('meeting.createSuccess'));
      setCurrentMeeting(response.meeting as any);
      onSuccess?.();
      onClose();
      
      // Navigate to meeting room using React Router
      navigate(`/meet/${response.meeting.meetingId}`);
    } catch (error: any) {
      console.error('Failed to create meeting:', error);
      
      // Extract error message
      let errorMessage = t('errors.generic', { defaultValue: 'Failed to create meeting' });
      
      if (error?.error) {
        errorMessage = error.error;
      } else if (error?.message) {
        errorMessage = error.message;
      } else if (error?.response?.data?.error) {
        errorMessage = error.response.data.error;
      }
      
      // Check if it's an auth error
      if (error?.code === 'ECONNREFUSED' || error?.code === 'ERR_NETWORK') {
        errorMessage = 'Cannot connect to server. Please check your connection.';
      } else if (error?.message?.includes('timeout') || error?.code === 'ECONNABORTED') {
        errorMessage = 'Request timed out. Please try again.';
      } else if (error?.response?.status === 401 || errorMessage?.toLowerCase().includes('authentication') || errorMessage?.toLowerCase().includes('unauthorized')) {
        errorMessage = 'Authentication failed. Please log in again.';
      }
      
      setSubmitError(errorMessage);
      announceToScreenReader(errorMessage, 'assertive');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('meeting.create')}
      size="md"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Input
          label={t('meeting.title')}
          placeholder={t('meeting.title')}
          error={errors.title?.message}
          {...register('title')}
          required
          aria-required="true"
        />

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
            {t('meeting.create')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

export default CreateMeetingModal;

