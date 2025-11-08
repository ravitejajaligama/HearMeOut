import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Dropdown, Toggle } from '../../../components/ui';
import { authStore } from '../../../stores/authStore';
import * as userApi from '../../../api/user';
import { announceToScreenReader } from '../../../utils/accessibility';
import type { UserPreferences } from '../../../types';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose }) => {
  const { t } = useTranslation();
  const user = authStore((state) => state.user);
  const fetchCurrentUser = authStore((state) => state.fetchCurrentUser);

  const [preferences, setPreferences] = useState<UserPreferences>(
    user?.preferences || {
      fontSize: 'medium',
      contrast: 'normal',
      signLanguage: 'none',
    }
  );

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const updatePreferences = async () => {
    setIsLoading(true);
    setError(null);
    try {
      await userApi.updatePreferences(preferences);
      await fetchCurrentUser();
      announceToScreenReader(t('common.success', { defaultValue: 'Settings saved' }));
      onClose();
    } catch (err) {
      setError('Failed to update preferences');
      announceToScreenReader('Failed to save settings', 'assertive');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('settings.title')}
      size="md"
      ariaLabelledBy="settings-modal-title"
    >
      <div className="space-y-6">
        {/* Accessibility Settings */}
        <section aria-labelledby="accessibility-heading">
          <h3 id="accessibility-heading" className="text-lg font-semibold text-gray-900 mb-4">
            {t('settings.accessibility')}
          </h3>

          {/* Font Size */}
          <div className="mb-4">
            <Dropdown
              label={t('captions.fontSize')}
              options={[
                { value: 'small', label: t('captions.fontSizeSmall') },
                { value: 'medium', label: t('captions.fontSizeMedium') },
                { value: 'large', label: t('captions.fontSizeLarge') },
              ]}
              value={preferences.fontSize}
              onChange={(value) =>
                setPreferences({ ...preferences, fontSize: value as any })
              }
            />
          </div>

          {/* Contrast Mode */}
          <div className="mb-4">
            <Toggle
              checked={preferences.contrast === 'high'}
              onChange={(checked) =>
                setPreferences({ ...preferences, contrast: checked ? 'high' : 'normal' })
              }
              label={t('settings.contrast')}
              description={
                preferences.contrast === 'high'
                  ? t('settings.contrastHigh')
                  : t('settings.contrastNormal')
              }
              ariaLabel={t('settings.contrast')}
            />
          </div>

          {/* Sign Language */}
          <div className="mb-4">
            <Dropdown
              label={t('settings.signLanguage')}
              options={[
                { value: 'none', label: t('settings.signLanguageNone') },
                { value: 'isl', label: t('settings.signLanguageISL') },
              ]}
              value={preferences.signLanguage}
              onChange={(value) =>
                setPreferences({ ...preferences, signLanguage: value as any })
              }
            />
          </div>
        </section>

        {/* Error Display */}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-600" role="alert">
            {error}
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center justify-end gap-3 border-t border-gray-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-gray-700 hover:text-gray-900 transition-colors"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={updatePreferences}
            disabled={isLoading}
            className="btn-primary"
          >
            {isLoading ? t('common.loading', { defaultValue: 'Saving...' }) : t('common.save')}
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default SettingsModal;

