import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  Briefcase,
  CheckCheck,
  CheckCircle2,
  Clock,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { competencyService } from '../../services/competencyService';

const NOTIFICATION_META = {
  TASK_ASSIGNED: {
    icon: Briefcase,
    iconBg: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400',
  },
  APPLICATION_SHORTLISTED: {
    icon: CheckCircle2,
    iconBg: 'bg-indigo-500/15 border-indigo-500/35 text-indigo-400',
  },
  APPLICATION_UNDER_REVIEW: {
    icon: Clock,
    iconBg: 'bg-amber-500/15 border-amber-500/35 text-amber-400',
  },
  APPLICATION_REJECTED: {
    icon: XCircle,
    iconBg: 'bg-rose-500/15 border-rose-500/35 text-rose-400',
  },
  ASSIGNMENT_COMPLETED: {
    icon: CheckCircle2,
    iconBg: 'bg-teal-500/15 border-teal-500/35 text-teal-400',
  },
  ASSIGNMENT_CANCELLED: {
    icon: AlertCircle,
    iconBg: 'bg-rose-500/15 border-rose-500/35 text-rose-400',
  },
};

const formatRelativeTime = (isoString) => {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

export const NotificationBell = () => {
  const navigate = useNavigate();
  const containerRef = useRef(null);

  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [isMarkingAll, setIsMarkingAll] = useState(false);

  const fetchNotifications = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setIsLoading(true);
    }
    setLoadError(null);
    try {
      const res = await competencyService.getNotifications(25, false);
      const list = Array.isArray(res?.data) ? res.data : [];
      setNotifications(list);
      setUnreadCount(
        typeof res?.unread_count === 'number'
          ? res.unread_count
          : list.filter((item) => !item.is_read).length
      );
    } catch (err) {
      if (!silent) {
        setLoadError(err?.message || 'Unable to load notifications.');
      }
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    const pollNotifications = async () => {
      try {
        const res = await competencyService.getNotifications(25, false);
        if (!isMounted) return;
        const list = Array.isArray(res?.data) ? res.data : [];
        setNotifications(list);
        setUnreadCount(
          typeof res?.unread_count === 'number'
            ? res.unread_count
            : list.filter((item) => !item.is_read).length
        );
      } catch {
        // Silent background refresh
      }
    };
    pollNotifications();
    const intervalId = window.setInterval(pollNotifications, 60000);
    return () => {
      isMounted = false;
      window.clearInterval(intervalId);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleOutsideClick = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen]);

  const handleToggle = () => {
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);
    if (nextOpen) {
      fetchNotifications({ silent: notifications.length > 0 });
    }
  };

  const handleItemClick = async (item) => {
    if (!item.is_read) {
      setNotifications((prev) =>
        prev.map((entry) =>
          entry.notification_id === item.notification_id
            ? { ...entry, is_read: true }
            : entry
        )
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      try {
        const res = await competencyService.markNotificationRead(item.notification_id);
        if (typeof res?.data?.unread_count === 'number') {
          setUnreadCount(res.data.unread_count);
        }
      } catch {
        fetchNotifications({ silent: true });
      }
    }
    setIsOpen(false);
    navigate(item.action_url || '/dashboard');
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0 || isMarkingAll) return;
    setIsMarkingAll(true);
    try {
      await competencyService.markAllNotificationsRead();
      setNotifications((prev) => prev.map((entry) => ({ ...entry, is_read: true })));
      setUnreadCount(0);
    } catch {
      fetchNotifications({ silent: false });
    } finally {
      setIsMarkingAll(false);
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={handleToggle}
        className="p-2 text-slate-400 hover:text-white hover:bg-[#151f38] rounded-xl transition-colors relative cursor-pointer"
        aria-label="Notifications"
        aria-expanded={isOpen}
        aria-haspopup="true"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#5a69f0] text-white text-[10px] font-bold flex items-center justify-center shadow-[0_0_10px_rgba(90,105,240,0.8)] border border-[#080d1a]">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          className="absolute right-0 mt-2 w-80 sm:w-96 bg-[#0d1428] border border-[#2b3a67] rounded-2xl shadow-2xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          role="region"
          aria-label="Notifications panel"
        >
          <div className="px-4 py-3 border-b border-[#1b2542] bg-[#080d1a] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-xs sm:text-sm font-bold text-white font-sora">
                Notifications
              </h3>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/35">
                  {unreadCount} new
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                disabled={isMarkingAll}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-300 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark all read</span>
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-[#1b2542]/70">
            {isLoading && notifications.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-slate-400">
                Loading notifications...
              </div>
            ) : loadError ? (
              <div className="py-8 px-4 text-center space-y-3">
                <p className="text-xs text-rose-300">{loadError}</p>
                <button
                  type="button"
                  onClick={() => fetchNotifications({ silent: false })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#151f38] hover:bg-[#1e2c4f] text-xs font-semibold text-indigo-300 border border-[#2b3a67] transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              </div>
            ) : notifications.length === 0 ? (
              <div className="py-10 px-5 text-center space-y-2">
                <div className="w-9 h-9 mx-auto rounded-xl bg-[#141d36] border border-[#24335c] flex items-center justify-center text-slate-400">
                  <Bell className="w-4 h-4" />
                </div>
                <p className="text-xs font-semibold text-slate-200">You&apos;re all caught up</p>
                <p className="text-[11px] text-slate-400">
                  Updates on task applications and confirmed assignments will appear here.
                </p>
              </div>
            ) : (
              notifications.map((item) => {
                const meta = NOTIFICATION_META[item.notification_type] || {
                  icon: Bell,
                  iconBg: 'bg-slate-800 border-slate-600/40 text-slate-300',
                };
                const IconComponent = meta.icon;
                return (
                  <button
                    key={item.notification_id}
                    type="button"
                    onClick={() => handleItemClick(item)}
                    className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                      item.is_read
                        ? 'hover:bg-[#111a33]/70'
                        : 'bg-indigo-950/25 hover:bg-indigo-950/40'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${meta.iconBg}`}
                    >
                      <IconComponent className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`text-xs leading-snug ${
                            item.is_read
                              ? 'font-medium text-slate-200'
                              : 'font-semibold text-white'
                          }`}
                        >
                          {item.title}
                        </p>
                        {!item.is_read && (
                          <span
                            className="w-2 h-2 rounded-full bg-[#5a69f0] shrink-0 mt-1 shadow-[0_0_8px_#5a69f0]"
                            aria-label="Unread notification"
                          />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-2">
                        {item.message}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {formatRelativeTime(item.created_at)}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
