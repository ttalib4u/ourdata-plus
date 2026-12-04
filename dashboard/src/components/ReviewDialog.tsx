import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '../api/client';
import { errorMessage } from '../lib/errors';
import { Modal } from './Modal';

interface Props {
  decision: 'approve' | 'reject';
  endpoint: string;
  approveDescription: string;
  onClose: () => void;
  onDone: () => void;
}

export function ReviewDialog({ decision, endpoint, approveDescription, onClose, onDone }: Props) {
  const [note, setNote] = useState('');
  const review = useMutation({
    mutationFn: () => api(endpoint, { method: 'POST', body: { decision, note: note.trim() || undefined } }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    review.mutate();
  }

  const approving = decision === 'approve';
  return (
    <Modal
      title={approving ? 'Approve this version' : 'Send back for changes'}
      description={approving ? approveDescription : 'The draft goes back to the administrators with your note.'}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit}>
        {review.isError && <div className="alert error">{errorMessage(review.error)}</div>}
        <div className="field">
          <label htmlFor="review-note">{approving ? 'Note (optional)' : 'What needs to change'}</label>
          <textarea id="review-note" rows={4} value={note} onChange={(e) => setNote(e.target.value)} required={!approving} />
        </div>
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={review.isPending}>
            {approving ? 'Approve' : 'Send back'}
          </button>
        </div>
      </form>
    </Modal>
  );
}