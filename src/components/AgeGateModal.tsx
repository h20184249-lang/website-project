import { ShieldAlert } from 'lucide-react';
import { BrandMark } from './BrandMark';

interface AgeGateModalProps {
  notice: string;
  onConfirm: () => void;
  onExit: () => void;
}

export function AgeGateModal({ notice, onConfirm, onExit }: AgeGateModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="age-gate-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#0e0e11] border border-white/10 p-6 sm:p-8 text-center">
        <div className="flex justify-center mb-5">
          <BrandMark />
        </div>

        <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-[#ed003b]/15 text-[#ed003b] mb-4">
          <ShieldAlert className="w-6 h-6" />
        </div>

        <h1
          id="age-gate-title"
          className="text-2xl font-bold text-white tracking-tight mb-2"
          style={{ textWrap: 'balance' }}
        >
          18+ Adult Entry Confirmation
        </h1>

        <p className="text-sm text-neutral-300 leading-relaxed mb-4">
          {notice}
        </p>

        <p className="text-xs text-neutral-400 leading-relaxed mb-6 pb-5 border-b border-white/10">
          By entering, you confirm you are legally permitted to view age-restricted material in your jurisdiction and accept our Terms of Service and Privacy Policy. Self-confirmation is not a substitute for statutory age verification where required by law.
        </p>

        <div className="flex flex-col sm:flex-row items-center gap-3">
          <button
            type="button"
            onClick={onConfirm}
            className="w-full sm:flex-1 h-12 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] text-white font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            I am 18 or older — Enter
          </button>
          <button
            type="button"
            onClick={onExit}
            className="w-full sm:w-auto px-5 h-12 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 font-medium text-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            Leave
          </button>
        </div>
      </div>
    </div>
  );
}
