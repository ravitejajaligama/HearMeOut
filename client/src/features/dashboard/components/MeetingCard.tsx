import React from 'react';
import { useTranslation } from 'react-i18next';
import { Calendar, Users, Copy, Trash2, Play } from 'lucide-react';
import { Card, Button, IconButton, Avatar } from '../../../components/ui';
import { Meeting } from '../../../types';
import { formatDateTime } from '../../../utils/date';
import * as meetingsApi from '../../../api/meetings';
import { announceToScreenReader } from '../../../utils/accessibility';

interface MeetingCardProps {
  meeting: Meeting;
  onJoin: (meetingId: string) => void;
  onDelete?: () => void;
}

const MeetingCard: React.FC<MeetingCardProps> = ({ meeting, onJoin, onDelete }) => {
  const { t } = useTranslation();

  const copyLink = async (meetingId: string) => {
    const link = `${window.location.origin}/meet/${meetingId}`;
    await navigator.clipboard.writeText(link);
    announceToScreenReader(t('meeting.linkCopied'));
  };

  const handleDelete = async () => {
    if (window.confirm(t('common.confirm'))) {
      try {
        await meetingsApi.deleteMeeting(meeting.meetingId);
        announceToScreenReader(t('meeting.endSuccess'));
        onDelete?.();
      } catch (error) {
        console.error('Failed to delete meeting:', error);
      }
    }
  };

  return (
    <Card className="hover:shadow-lg transition-shadow">
      <div className="flex items-start justify-between mb-4">
        <h3 className="text-lg font-semibold text-gray-900">{meeting.title}</h3>
        {meeting.isActive && (
          <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-800">
            {t('meeting.live')}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 text-sm text-gray-600 mb-4">
        <Calendar className="h-4 w-4" />
        <span>{formatDateTime(new Date(meeting.createdAt))}</span>
      </div>

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Avatar name={meeting.host} size="sm" />
          <span className="text-sm text-gray-600">{t('meeting.host')}</span>
        </div>

        <div className="flex items-center gap-2">
          <IconButton
            icon={<Copy className="h-4 w-4" />}
            variant="ghost"
            size="sm"
            ariaLabel={t('meeting.copyLink')}
            onClick={() => copyLink(meeting.meetingId)}
          />
          <IconButton
            icon={<Trash2 className="h-4 w-4" />}
            variant="ghost"
            size="sm"
            ariaLabel={t('meeting.end')}
            onClick={handleDelete}
          />
          <Button
            variant="primary"
            size="sm"
            onClick={() => onJoin(meeting.meetingId)}
            leftIcon={<Play className="h-4 w-4" />}
          >
            {t('meeting.join')}
          </Button>
        </div>
      </div>
    </Card>
  );
};

export default MeetingCard;

