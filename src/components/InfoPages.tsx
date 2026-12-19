import { useState, type FormEvent } from 'react';
import { Mail, ShieldCheck } from 'lucide-react';
import type { WebsiteSettings } from '../types';
import { apiRequest } from '../lib/api';

interface InfoPageProps {
  page: 'about' | 'contact' | 'privacy' | 'terms';
  settings: WebsiteSettings;
  onToast: (message: string) => void;
}

export function InfoPages({ page, settings, onToast }: InfoPageProps) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [sending, setSending] = useState(false);

  async function handleContactSubmit(e: FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return;
    setSending(true);
    try {
      await apiRequest('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          videoId: '',
          category: 'other',
          reason: reason.trim(),
          details: details.trim(),
          contactInfo: contactInfo.trim(),
        }),
      });
      setReason('');
      setDetails('');
      setContactInfo('');
      onToast('Message submitted to the moderation & support desk.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  }

  if (page === 'contact') {
    return (
      <div className="max-w-2xl space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white mb-2">Contact & Support</h1>
          <p className="text-sm text-neutral-400">
            Reach out for account support, copyright takedown requests, or platform inquiries.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div className="rounded-xl bg-[#0e0e11] border border-white/10 p-4">
            <div className="inline-flex items-center gap-2 text-neutral-400 text-xs mb-1">
              <Mail className="w-4 h-4 text-[#ed003b]" />
              General Support
            </div>
            <p className="text-white font-medium">{settings.contactEmail}</p>
          </div>
          <div className="rounded-xl bg-[#0e0e11] border border-white/10 p-4">
            <div className="inline-flex items-center gap-2 text-neutral-400 text-xs mb-1">
              <ShieldCheck className="w-4 h-4 text-[#e5b94c]" />
              Copyright & Legal
            </div>
            <p className="text-white font-medium">{settings.copyrightEmail}</p>
          </div>
        </div>

        <form onSubmit={handleContactSubmit} className="rounded-2xl bg-[#0e0e11] border border-white/10 p-6 space-y-4">
          <h2 className="text-base font-semibold text-white">Send a Message</h2>
          <input
            type="text"
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Subject"
            className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500"
          />
          <input
            type="text"
            value={contactInfo}
            onChange={(e) => setContactInfo(e.target.value)}
            placeholder="Your email or phone"
            className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500"
          />
          <textarea
            rows={4}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="How can we help?"
            className="w-full p-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500"
          />
          <button
            type="submit"
            disabled={sending}
            className="px-6 h-11 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] text-white text-sm font-semibold cursor-pointer"
          >
            {sending ? 'Sending...' : 'Send Message'}
          </button>
        </form>
      </div>
    );
  }

  const contentMap = {
    about: { title: 'About Us', body: settings.aboutUs },
    privacy: { title: 'Privacy Policy', body: settings.privacyPolicy },
    terms: { title: 'Terms of Service', body: settings.termsOfService },
  };
  const info = contentMap[page];

  return (
    <div className="max-w-3xl space-y-5">
      <h1 className="text-2xl sm:text-3xl font-bold text-white">{info.title}</h1>
      <div className="rounded-2xl bg-[#0e0e11] border border-white/10 p-6 sm:p-8 text-sm text-neutral-300 leading-relaxed whitespace-pre-line">
        {info.body}
      </div>
      <p className="text-xs text-neutral-500">
        {settings.ageGateNotice}
      </p>
    </div>
  );
}
