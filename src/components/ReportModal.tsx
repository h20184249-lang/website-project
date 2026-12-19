import { useState, type FormEvent } from 'react';
import { Flag, X } from 'lucide-react';
import type { ReportCategory } from '../types';
import { apiRequest } from '../lib/api';

interface ReportModalProps {
  videoId: string;
  videoTitle: string;
  commentId?: string;
  commentSnippet?: string;
  onClose: () => void;
  onSubmitted: () => void;
}

const REPORT_CATEGORIES: Array<{ value: ReportCategory; label: string }> = [
  { value: 'copyright', label: 'Copyright / Ownership Complaint' },
  { value: 'non_consensual', label: 'Non-Consensual Content' },
  { value: 'underage', label: 'Underage / Safety Concern' },
  { value: 'illegal', label: 'Illegal Material' },
  { value: 'spam', label: 'Spam or Misleading' },
  { value: 'other', label: 'Other Policy Issue' },
];

export function ReportModal({
  videoId,
  videoTitle,
  commentId,
  commentSnippet,
  onClose,
  onSubmitted,
}: ReportModalProps) {
  const [category, setCategory] = useState<ReportCategory>(commentId ? 'spam' : 'copyright');
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!reason.trim()) {
      setError('Please enter a short summary of the issue.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          videoId,
          commentId,
          category,
          reason: reason.trim(),
          details: details.trim(),
          contactInfo: contactInfo.trim(),
        }),
      });
      onSubmitted();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg rounded-2xl bg-[#0e0e11] border border-white/10 p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex items-center gap-2.5">
            <Flag className="w-5 h-5 text-[#ed003b] shrink-0" />
            <div>
              <h2 className="text-lg font-bold text-white">
                {commentId ? 'Report Comment' : 'Report / Takedown Request'}
              </h2>
              <p className="text-xs text-neutral-400 line-clamp-1">
                {commentSnippet ? `"${commentSnippet}"` : videoTitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report dialog"
            className="p-2 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">
              Complaint Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ReportCategory)}
              className="w-full h-11 px-3 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white"
            >
              {REPORT_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">
              Short Summary
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={140}
              placeholder="Briefly describe the violation or claim"
              className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">
              Details & Evidence Links (optional)
            </label>
            <textarea
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              maxLength={1500}
              rows={4}
              placeholder="Provide ownership verification details, timestamps, or relevant context."
              className="w-full p-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">
              Contact Email or Phone (for follow-up)
            </label>
            <input
              type="text"
              value={contactInfo}
              onChange={(e) => setContactInfo(e.target.value)}
              maxLength={160}
              placeholder="you@example.com"
              className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500"
            />
          </div>

          {error && <p className="text-xs text-[#ff4d7d]">{error}</p>}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 h-11 rounded-xl bg-white/5 hover:bg-white/10 text-sm text-neutral-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 h-11 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] disabled:opacity-60 text-sm font-semibold text-white cursor-pointer"
            >
              {submitting ? 'Submitting...' : 'Submit Report'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
