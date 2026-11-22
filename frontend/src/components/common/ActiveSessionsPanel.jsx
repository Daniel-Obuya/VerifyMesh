import React, { useState, useEffect, useCallback } from 'react';
import { Monitor, ShieldCheck, Trash2, RefreshCw, Clock, Globe } from 'lucide-react';
import { authService } from '../../services/authService';

/**
 * Reusable User-Level Active Sessions Panel.
 * Displays device/browser info, IP, creation time, last activity, status,
 * current-session indicator, and allows revoking other active sessions.
 * Never exposes raw tokens or session secrets.
 */
export const ActiveSessionsPanel = ({ compact = false }) => {
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authService.getMySessions();
      setSessions(res?.data || []);
    } catch (err) {
      setError(err?.message || 'Unable to load active sessions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const handleRevokeSession = async (sessionId) => {
    setActionBusy(true);
    try {
      await authService.revokeMySession(sessionId);
      await loadSessions();
    } catch (err) {
      setError(err?.message || 'Failed to revoke session.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRevokeOthers = async () => {
    setActionBusy(true);
    try {
      await authService.revokeOtherSessions();
      await loadSessions();
    } catch (err) {
      setError(err?.message || 'Failed to revoke other sessions.');
    } finally {
      setActionBusy(false);
    }
  };

  const otherActiveCount = sessions.filter((s) => s.status === 'ACTIVE' && !s.is_current).length;

  return (
    <div className="bg-[#0b1020] rounded-2xl border border-[#1b2542] p-5 sm:p-6 space-y-4 text-[#e8ebf7]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold font-sora text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-400" />
            <span>Active Sessions &amp; Devices</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Monitor where your account is signed in and revoke unrecognized devices.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadSessions}
            disabled={loading || actionBusy}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#151f38] text-slate-200 hover:text-white border border-[#2b3a67] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {otherActiveCount > 0 && (
            <button
              type="button"
              onClick={handleRevokeOthers}
              disabled={actionBusy}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-950/50 text-rose-300 hover:text-white border border-rose-500/40 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Revoke Other Sessions ({otherActiveCount})</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-8 text-center text-xs text-slate-400">Loading your sessions...</div>
      ) : sessions.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-400">No session records found.</div>
      ) : (
        <div className={`space-y-2.5 ${compact ? 'max-h-[55vh] overflow-y-auto pr-1' : ''}`}>
          {sessions.map((s) => (
            <div
              key={s.session_id}
              className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                s.is_current
                  ? 'bg-indigo-950/25 border-indigo-500/40'
                  : s.status === 'ACTIVE'
                  ? 'bg-[#0d1428] border-[#1b2542]'
                  : 'bg-[#070b14] border-[#1b2542]/60 opacity-70'
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Monitor className="w-4 h-4 text-indigo-400 shrink-0" />
                  <span className="text-xs font-semibold text-white truncate max-w-md" title={s.device_info}>
                    {s.device_info || 'Unknown Browser'}
                  </span>
                  {s.is_current && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-950/70 text-emerald-300 border border-emerald-500/40">
                      Current Session
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                      s.status === 'ACTIVE'
                        ? 'bg-blue-950/60 text-blue-300 border-blue-500/40'
                        : s.status === 'REVOKED'
                        ? 'bg-rose-950/60 text-rose-300 border-rose-500/40'
                        : 'bg-slate-900/70 text-slate-400 border-slate-700/50'
                    }`}
                  >
                    {s.status}
                  </span>
                </div>
                <div className="flex items-center gap-4 text-[11px] text-slate-400 flex-wrap">
                  <span className="flex items-center gap-1">
                    <Globe className="w-3 h-3 text-slate-500" />
                    IP: {s.ip_address || 'unknown'}
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3 text-slate-500" />
                    Started: {s.created_at ? new Date(s.created_at).toLocaleString() : '—'}
                  </span>
                  <span>
                    Last activity: {s.last_activity_at ? new Date(s.last_activity_at).toLocaleString() : '—'}
                  </span>
                </div>
              </div>

              {s.status === 'ACTIVE' && !s.is_current && (
                <button
                  type="button"
                  onClick={() => handleRevokeSession(s.session_id)}
                  disabled={actionBusy}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 hover:text-white border border-rose-500/30 shrink-0 cursor-pointer disabled:opacity-50"
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
