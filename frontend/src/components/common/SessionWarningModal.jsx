import React from 'react';
import { ShieldAlert, Clock, LogOut, RefreshCw } from 'lucide-react';

/**
 * Global Session Expiration Warning Modal
 * Appears 2 minutes before role-based inactivity expiration (or 8h absolute lifetime).
 */
export const SessionWarningModal = ({
  isOpen,
  remainingSeconds,
  isAbsoluteWarning,
  isRenewing,
  onStayLoggedIn,
  onLogout,
}) => {
  if (!isOpen) return null;

  const mins = Math.floor(Math.max(0, remainingSeconds) / 60);
  const secs = Math.max(0, remainingSeconds) % 60;
  const formattedTime = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="session-warning-title"
    >
      <div className="w-full max-w-md bg-[#0b1020] rounded-2xl border border-amber-500/40 shadow-2xl overflow-hidden text-[#e8ebf7]">
        <div className="p-6 space-y-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h3 id="session-warning-title" className="text-base font-bold font-sora text-white">
                Session Expiring Soon
              </h3>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                {isAbsoluteWarning
                  ? 'Your 8-hour maximum session lifetime is almost over. Please save your work and sign in again to continue.'
                  : 'Your VerifyMesh session is about to expire due to inactivity. Choose an action below to continue or sign out safely.'}
              </p>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#070b14] border border-[#1b2542] flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Clock className="w-4 h-4 text-amber-400" />
              <span>Time remaining</span>
            </div>
            <span className="text-2xl font-mono font-bold text-amber-300 tracking-wider">
              {formattedTime}
            </span>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onLogout}
              disabled={isRenewing}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#151f38] hover:bg-rose-950/50 text-slate-200 hover:text-rose-200 border border-[#2b3a67] hover:border-rose-500/40 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log Out</span>
            </button>
            {!isAbsoluteWarning && (
              <button
                type="button"
                onClick={onStayLoggedIn}
                disabled={isRenewing}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white shadow-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRenewing ? 'animate-spin' : ''}`} />
                <span>{isRenewing ? 'Renewing...' : 'Stay Logged In'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
