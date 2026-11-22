import React, { useState } from 'react';
import { Lock, Eye, EyeOff, CheckCircle2, AlertCircle, ShieldCheck } from 'lucide-react';
import { authService } from '../../services/authService';
import { useAuth } from '../../context/AuthContext';

/**
 * Standard Authenticated Change Password Panel.
 * Enforces current password verification, strength validation, and session revocation policy.
 */
export const ChangePasswordPanel = () => {
  const { logout } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [signOutAllDevices, setSignOutAllDevices] = useState(false);

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const hasMinLength = newPassword.length >= 8;
  const hasLetterAndNumber = /[A-Za-z]/.test(newPassword) && /\d/.test(newPassword);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (!currentPassword) {
      setError('Please enter your current password.');
      return;
    }
    if (!hasMinLength || !hasLetterAndNumber) {
      setError('New password must be at least 8 characters and include a letter and a number.');
      return;
    }
    if (!passwordsMatch) {
      setError('New passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authService.changePassword({
        currentPassword,
        newPassword,
        confirmPassword,
        signOutAllDevices,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (res?.signed_out_current) {
        await logout('Password changed successfully. Please sign in with your new password.');
        return;
      }
      setSuccessMsg(res?.message || 'Password updated successfully.');
    } catch (err) {
      setError(err?.message || 'Failed to update password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-5 sm:p-6 space-y-4 text-[#e8ebf7]">
      <div>
        <h3 className="text-base font-bold font-sora text-white flex items-center gap-2">
          <Lock className="w-4 h-4 text-indigo-400" />
          <span>Change Password</span>
        </h3>
        <p className="text-xs text-slate-400 mt-0.5">
          Update your password. Other active sessions on your account are automatically signed out.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">Current Password</label>
          <div className="relative">
            <input
              type={showCurrent ? 'text' : 'password'}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              required
              className="w-full px-3.5 py-2 pr-10 rounded-xl bg-[#0d1428] border border-[#2b3a67] text-xs text-white focus:outline-none focus:border-indigo-400"
              placeholder="Enter current password"
            />
            <button
              type="button"
              onClick={() => setShowCurrent(!showCurrent)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
            >
              {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">New Password</label>
            <div className="relative">
              <input
                type={showNew ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                required
                className="w-full px-3.5 py-2 pr-10 rounded-xl bg-[#0d1428] border border-[#2b3a67] text-xs text-white focus:outline-none focus:border-indigo-400"
                placeholder="Min 8 chars, letter + number"
              />
              <button
                type="button"
                onClick={() => setShowNew(!showNew)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                aria-label={showNew ? 'Hide new password' : 'Show new password'}
              >
                {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Confirm New Password</label>
            <input
              type={showNew ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              required
              className="w-full px-3.5 py-2 rounded-xl bg-[#0d1428] border border-[#2b3a67] text-xs text-white focus:outline-none focus:border-indigo-400"
              placeholder="Re-enter new password"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
          <span className={hasMinLength ? 'text-emerald-400' : ''}>
            {hasMinLength ? '✓' : '•'} 8+ characters
          </span>
          <span className={hasLetterAndNumber ? 'text-emerald-400' : ''}>
            {hasLetterAndNumber ? '✓' : '•'} Letter &amp; number
          </span>
          <span className={passwordsMatch ? 'text-emerald-400' : ''}>
            {passwordsMatch ? '✓' : '•'} Passwords match
          </span>
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none pt-1">
          <input
            type="checkbox"
            checked={signOutAllDevices}
            onChange={(e) => setSignOutAllDevices(e.target.checked)}
            className="rounded border-[#2b3a67] bg-[#0d1428] text-indigo-500"
          />
          <span>Also sign out this current device after changing password</span>
        </label>

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{isSubmitting ? 'Updating...' : 'Update Password'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
