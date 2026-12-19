import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Crown,
  Lock,
  ShieldCheck,
  Unlock,
  X,
} from 'lucide-react';
import type { VideoPart } from '../types';
import { apiRequest } from '../lib/api';

interface PartUnlockModalProps {
  videoId: string;
  part: VideoPart;
  onClose: () => void;
  onPartUpdated: (updated: VideoPart) => void;
  onWatchPart: (part: VideoPart) => void;
  onDownloadPart: (part: VideoPart) => void;
  onOpenAuth: () => void;
  onToast: (message: string) => void;
}

function formatRemaining(seconds: number): string {
  if (seconds <= 0) return 'Expired';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m remaining`;
  if (mins > 0) return `${mins}m ${secs}s remaining`;
  return `${secs}s remaining`;
}

const ACCESS_METHOD_LABEL: Record<VideoPart['accessMethod'], string> = {
  free: 'Free Access',
  premium: 'Premium Membership',
  admin_approved: 'Admin Approval Required',
  verified_reward: 'Verified Partner Reward',
};

export function PartUnlockModal({
  videoId,
  part,
  onClose,
  onPartUpdated,
  onWatchPart,
  onDownloadPart,
  onOpenAuth,
  onToast,
}: PartUnlockModalProps) {
  const [currentPart, setCurrentPart] = useState<VideoPart>(part);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [remainingSec, setRemainingSec] = useState<number | null>(
    part.accessState?.remainingSeconds ?? null,
  );

  useEffect(() => {
    setCurrentPart(part);
    setRemainingSec(part.accessState?.remainingSeconds ?? null);
  }, [part]);

  // Display countdown strictly from server-issued expiresAt timestamp (never grants access!)
  useEffect(() => {
    if (!currentPart.accessState?.expiresAt || !currentPart.accessState.unlocked) return;
    const expiryMs = new Date(currentPart.accessState.expiresAt).getTime();
    const tick = () => {
      const left = Math.max(0, Math.floor((expiryMs - Date.now()) / 1000));
      setRemainingSec(left);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [currentPart.accessState?.expiresAt, currentPart.accessState?.unlocked]);

  const access = currentPart.accessState;
  const totalSteps = Math.max(1, access?.totalSteps ?? currentPart.requiredSteps.length ?? 1);
  const completedSteps = access?.completedStepsCount ?? 0;
  const isUnlocked = Boolean(access?.unlocked && (remainingSec === null || remainingSec > 0));
  const remainingSteps = Math.max(0, totalSteps - completedSteps);
  const progressPct = Math.min(100, Math.round((completedSteps / totalSteps) * 100));

  async function handlePrimaryAction() {
    if (isUnlocked) {
      onWatchPart(currentPart);
      onClose();
      return;
    }

    setSubmitting(true);
    setStatusMessage('');
    try {
      const res = await apiRequest<{ part?: VideoPart; message?: string; error?: string }>(
        `/api/videos/${videoId}/parts/${currentPart.id}/request-access`,
        { method: 'POST' },
      );
      if (res.part) {
        setCurrentPart(res.part);
        onPartUpdated(res.part);
      }
      if (res.message) {
        setStatusMessage(res.message);
        onToast(res.message);
      } else if (res.part?.accessState?.unlocked) {
        onToast(`${currentPart.title} unlocked.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to process access request.';
      setStatusMessage(msg);
      onToast(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/95 backdrop-blur-md p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unlock-part-title"
    >
      <div className="relative w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#0e0e12] border border-[#ed003b]/60 shadow-[0_0_50px_rgba(237,0,59,0.25)] max-h-[94vh] overflow-y-auto">
        {/* Top Glowing Accent Bar */}
        <div className="h-1 w-full bg-gradient-to-r from-[#ed003b] via-[#ff1680] to-[#ed003b]" />

        <div className="p-5 sm:p-7 space-y-5">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border ${
                  isUnlocked
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                    : 'bg-[#ed003b]/15 border-[#ed003b]/50 text-[#ff1680]'
                }`}
              >
                {isUnlocked ? <Unlock className="w-6 h-6" /> : <Lock className="w-6 h-6" />}
              </div>
              <div className="min-w-0">
                <h2
                  id="unlock-part-title"
                  className="text-lg sm:text-xl font-bold text-white leading-snug"
                >
                  Unlock Video Part {currentPart.partNumber}{' '}
                  <span className="inline-block ml-1 px-1.5 py-0.5 rounded bg-[#ed003b]/20 border border-[#ed003b]/50 text-[#ff4588] text-xs font-mono align-middle">
                    {currentPart.quality}
                  </span>
                </h2>
                <p className="text-sm text-neutral-400 truncate mt-0.5">{currentPart.title}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close unlock screen"
              className="min-w-[44px] min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-neutral-300 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Progress Counter Card */}
          <div className="rounded-2xl bg-[#14141b] border border-[#ed003b]/35 p-4 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="font-semibold text-white">Unlock Progress</span>
              <span className="font-mono font-bold text-base tabular-nums text-[#ff4588]">
                {completedSteps}/{totalSteps}
              </span>
            </div>

            <div className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#ed003b] to-[#ff1680] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-neutral-300 font-medium">
                Status:{' '}
                <span className={isUnlocked ? 'text-emerald-400' : 'text-[#ffdf8a]'}>
                  {isUnlocked
                    ? 'Unlocked'
                    : access?.status === 'pending_approval'
                      ? 'Pending Admin Approval'
                      : access?.status === 'revoked'
                        ? 'Revoked'
                        : access?.status === 'expired'
                          ? 'Expired'
                          : 'Locked'}
                </span>
              </span>
              <span className="text-neutral-400 tabular-nums">
                {isUnlocked && remainingSec !== null
                  ? formatRemaining(remainingSec)
                  : isUnlocked
                    ? 'Permanent access'
                    : `${remainingSteps} step${remainingSteps === 1 ? '' : 's'} remaining`}
              </span>
            </div>
          </div>

          {/* Access Policy Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-neutral-400">
            <span className="inline-flex items-center gap-1.5">
              {currentPart.accessMethod === 'premium' ? (
                <Crown className="w-4 h-4 text-[#e5b94c]" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-[#ff4588]" />
              )}
              {ACCESS_METHOD_LABEL[currentPart.accessMethod]}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              {currentPart.accessDurationHours > 0
                ? `Valid for ${currentPart.accessDurationHours}h`
                : 'No expiration'}
            </span>
          </div>

          {/* Rounded Numbered Step Cards */}
          <div className="space-y-2.5">
            {currentPart.requiredSteps.map((step) => {
              const done = Boolean(
                isUnlocked || access?.completedStepIds.includes(step.id),
              );
              const isPendingStep =
                !done && access?.status === 'pending_approval' && step.stepNumber === 2;
              return (
                <div
                  key={step.id}
                  className={`flex items-start gap-3.5 p-4 rounded-2xl border transition-colors ${
                    done
                      ? 'bg-emerald-500/10 border-emerald-500/40'
                      : isPendingStep
                        ? 'bg-[#e5b94c]/10 border-[#e5b94c]/40'
                        : 'bg-[#14141b] border-white/10'
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center font-mono text-sm font-bold shrink-0 ${
                      done
                        ? 'bg-emerald-500 text-black'
                        : isPendingStep
                          ? 'bg-[#e5b94c] text-black'
                          : 'bg-gradient-to-br from-[#ed003b] to-[#ff1680] text-white'
                    }`}
                  >
                    {done ? <CheckCircle2 className="w-5 h-5" /> : step.stepNumber}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white">{step.label}</p>
                    <p className="text-xs text-neutral-400 leading-relaxed mt-0.5">
                      {step.description}
                    </p>
                  </div>
                  <div className="shrink-0 mt-1">
                    {done ? (
                      <Unlock className="w-4 h-4 text-emerald-400" />
                    ) : isPendingStep ? (
                      <Clock className="w-4 h-4 text-[#e5b94c]" />
                    ) : (
                      <Lock className="w-4 h-4 text-neutral-500" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {(statusMessage || access?.message) && (
            <div className="rounded-xl bg-white/[0.04] border border-white/10 px-4 py-3 text-xs text-neutral-300 leading-relaxed">
              {statusMessage || access?.message}
            </div>
          )}

          {currentPart.accessMethod === 'verified_reward' && (
            <p className="text-[11px] text-neutral-400 leading-relaxed">
              Compliance notice: Standard Adsterra impressions, clicks, popunders, and Smartlink visits are never counted as unlock rewards. Only server-verified callbacks from providers that explicitly permit incentivized traffic can advance these steps.
            </p>
          )}

          {/* Primary Actions */}
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={handlePrimaryAction}
              className="w-full h-13 rounded-2xl bg-gradient-to-r from-[#ed003b] to-[#ff1680] hover:brightness-110 disabled:opacity-60 text-white font-bold text-base shadow-[0_6px_28px_rgba(237,0,59,0.4)] transition-all cursor-pointer"
            >
              {submitting
                ? 'Verifying with Server...'
                : isUnlocked
                  ? `Watch Part ${currentPart.partNumber} [${currentPart.quality}]`
                  : currentPart.accessMethod === 'admin_approved'
                    ? access?.status === 'pending_approval'
                      ? 'Check Approval Status'
                      : 'Request Admin Approval'
                    : currentPart.accessMethod === 'premium'
                      ? 'Verify VIP Membership'
                      : currentPart.accessMethod === 'verified_reward'
                        ? 'Check Server Verification'
                        : `Unlock Video Part ${currentPart.partNumber}`}
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              {isUnlocked ? (
                <button
                  type="button"
                  onClick={() => onDownloadPart(currentPart)}
                  className="h-11 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white text-sm font-semibold cursor-pointer"
                >
                  Download Part
                </button>
              ) : currentPart.accessMethod === 'premium' ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAuth();
                  }}
                  className="h-11 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white text-sm font-semibold cursor-pointer"
                >
                  Sign In
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="h-11 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 text-sm font-medium cursor-pointer"
                >
                  Later
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="h-11 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 text-sm font-medium cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
