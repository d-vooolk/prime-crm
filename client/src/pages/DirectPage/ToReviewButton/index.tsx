import React, { useState } from 'react';
import { Button, Input, Modal, Tooltip } from 'antd';
import { FlagOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { instagramApi } from '@/api/instagram.api';
import { instagramKeys } from '@/hooks/useInstagram';
import { useNotify } from '@/hooks/useNotify';

interface ToReviewButtonProps {
  igUserId: string;
}

/** «На разбор»: диалог уходит в «Нейросеть» → «Вопросы», чтобы дописать нейросети правило */
export const ToReviewButton: React.FC<ToReviewButtonProps> = ({ igUserId }) => {
  const notify = useNotify();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  const submit = async () => {
    setSending(true);
    try {
      await instagramApi.aiToReview(igUserId, note);
      notify.toast.success('Диалог отправлен на разбор');
      qc.invalidateQueries({ queryKey: instagramKeys.aiQuestionsCount });
      setOpen(false);
      setNote('');
    } catch (e) {
      notify.error(e, 'Не удалось отправить на разбор');
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <Tooltip title="На разбор — научить нейросеть по этому диалогу">
        <Button icon={<FlagOutlined />} onClick={() => setOpen(true)} aria-label="На разбор" />
      </Tooltip>
      <Modal
        open={open}
        title="Диалог на разбор"
        okText="Отправить"
        cancelText="Отмена"
        onOk={submit}
        okButtonProps={{ loading: sending }}
        onCancel={() => setOpen(false)}
        destroyOnHidden
      >
        <Input.TextArea
          value={note}
          onChange={e => setNote(e.target.value)}
          autoSize={{ minRows: 3, maxRows: 8 }}
          maxLength={2000}
          placeholder="Что нейросеть сделала не так или чему научить (необязательно)"
        />
      </Modal>
    </>
  );
};
