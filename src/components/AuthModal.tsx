import { useState, type FormEvent } from 'react';
import { Mail, Phone, ShieldCheck, X } from 'lucide-react';
import type { UserProfile } from '../types';
import { apiRequest, setUserToken } from '../lib/api';

interface AuthModalProps {
  currentUser: UserProfile | null;
  initialMode?: 'login' | 'register';
  onClose: () => void;
  onAuthenticated: (user: UserProfile, mode: 'login' | 'register') => void;
}

export function AuthModal({
  currentUser,
  initialMode = 'login',
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [loginMethod, setLoginMethod] = useState<'phone' | 'email'>('phone');

  // Registration fields
  const [fullName, setFullName] = useState(
    currentUser?.role === 'guest' ? '' : currentUser?.username || '',
  );
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  function mapBengaliError(err: unknown, fallback: string): string {
    if (err instanceof Error && err.message) {
      return err.message;
    }
    return fallback;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (mode === 'register') {
      const trimmedName = fullName.trim();
      const trimmedEmail = email.trim().toLowerCase();
      const trimmedPhone = phone.trim();

      if (trimmedName.length < 2) {
        setError('অনুগ্রহ করে আপনার পুরো নাম লিখুন (কমপক্ষে ২ অক্ষর)।');
        return;
      }
      if (!trimmedEmail && !trimmedPhone) {
        setError('কমপক্ষে একটি ইমেইল ঠিকানা অথবা মোবাইল নম্বর দিন।');
        return;
      }
      if (password.length < 6) {
        setError('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
        return;
      }
      if (password !== confirmPassword) {
        setError('পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মিলছে না।');
        return;
      }

      setLoading(true);
      try {
        const res = await apiRequest<{ user: UserProfile; token: string }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            fullName: trimmedName,
            username: trimmedName,
            email: trimmedEmail || undefined,
            phone: trimmedPhone || undefined,
            password,
            confirmPassword,
            guestId: currentUser?.role === 'guest' ? currentUser.id : undefined,
          }),
        });
        if (res.token) setUserToken(res.token);
        onAuthenticated(res.user, 'register');
        onClose();
      } catch (err) {
        setError(mapBengaliError(err, 'অ্যাকাউন্ট তৈরি করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'));
      } finally {
        setLoading(false);
      }
      return;
    }

    // Login mode
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedPhone = phone.trim();
    if (loginMethod === 'email' && !trimmedEmail) {
      setError('অনুগ্রহ করে আপনার ইমেইল ঠিকানা দিন।');
      return;
    }
    if (loginMethod === 'phone' && !trimmedPhone) {
      setError('অনুগ্রহ করে আপনার মোবাইল নম্বর দিন।');
      return;
    }
    if (!password) {
      setError('অনুগ্রহ করে আপনার পাসওয়ার্ড দিন।');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{ user: UserProfile; token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(
          loginMethod === 'email'
            ? { email: trimmedEmail, password }
            : { phone: trimmedPhone, password },
        ),
      });
      if (res.token) setUserToken(res.token);
      onAuthenticated(res.user, 'login');
      onClose();
    } catch (err) {
      setError(mapBengaliError(err, 'লগইন করা যায়নি। তথ্য যাচাই করে আবার চেষ্টা করুন।'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl bg-[#0e0e11] border border-white/10 p-6">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="text-xl font-bold text-white">
              {mode === 'login' ? 'Sign In' : 'Create Free Account'}
            </h2>
            <p className="text-[11px] text-neutral-400 mt-0.5">
              {mode === 'login'
                ? 'Login with Email or Mobile Number'
                : 'No OTP, CAPTCHA, or email verification required'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close auth dialog"
            className="p-2 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode toggle */}
        <div className="flex gap-1 p-1 bg-[#15151a] rounded-xl mb-5">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`flex-1 h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              mode === 'login' ? 'bg-[#ed003b] text-white' : 'text-neutral-400 hover:text-white'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`flex-1 h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              mode === 'register' ? 'bg-[#ed003b] text-white' : 'text-neutral-400 hover:text-white'
            }`}
          >
            Register
          </button>
        </div>

        {mode === 'register' && currentUser?.role === 'guest' && (
          <div className="flex items-start gap-2 rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2.5 mb-4 text-[11px] text-neutral-300">
            <ShieldCheck className="w-4 h-4 text-[#ff1680] shrink-0 mt-0.5" />
            <span>
              Your guest watch history, likes, saved videos, downloads, and comments will be preserved automatically.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
          {mode === 'login' && (
            <div className="flex gap-2 mb-1">
              <button
                type="button"
                onClick={() => {
                  setLoginMethod('phone');
                  setError('');
                }}
                className={`flex-1 h-9 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  loginMethod === 'phone'
                    ? 'bg-[#ed003b]/15 border-[#ed003b]/60 text-white'
                    : 'bg-[#15151a] border-white/10 text-neutral-400 hover:text-white'
                }`}
              >
                <Phone className="w-3.5 h-3.5" />
                Mobile Number
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginMethod('email');
                  setError('');
                }}
                className={`flex-1 h-9 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  loginMethod === 'email'
                    ? 'bg-[#ed003b]/15 border-[#ed003b]/60 text-white'
                    : 'bg-[#15151a] border-white/10 text-neutral-400 hover:text-white'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                Email Address
              </button>
            </div>
          )}

          {mode === 'register' && (
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">Full Name</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                minLength={2}
                maxLength={60}
                placeholder="Enter your full name"
                className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#ed003b]/60"
              />
            </div>
          )}

          {(mode === 'register' || loginMethod === 'email') && (
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                Email Address {mode === 'register' && <span className="text-neutral-500 font-normal">(or provide Mobile below)</span>}
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                placeholder="name@example.com"
                className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#ed003b]/60"
              />
            </div>
          )}

          {(mode === 'register' || loginMethod === 'phone') && (
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                Mobile Number {mode === 'register' && <span className="text-neutral-500 font-normal">(optional if Email entered)</span>}
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
                placeholder="01XXXXXXXXX"
                className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#ed003b]/60"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={mode === 'register' ? 6 : 1}
              placeholder={mode === 'register' ? 'Minimum 6 characters' : 'Enter password'}
              className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#ed003b]/60"
            />
          </div>

          {mode === 'register' && (
            <div>
              <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                Confirm Password
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                autoComplete="new-password"
                minLength={6}
                placeholder="Re-enter password"
                className="w-full h-11 px-3.5 rounded-xl bg-[#15151a] border border-white/10 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#ed003b]/60"
              />
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-[#ed003b]/10 border border-[#ed003b]/40 px-3.5 py-2.5 text-xs text-[#ff6b93] leading-relaxed">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 rounded-xl bg-[#ed003b] hover:bg-[#ff1680] disabled:opacity-60 text-white font-semibold text-sm transition-colors cursor-pointer"
          >
            {loading
              ? 'অনুগ্রহ করে অপেক্ষা করুন...'
              : mode === 'login'
                ? 'Sign In'
                : 'Create Free Account'}
          </button>
        </form>
      </div>
    </div>
  );
}
