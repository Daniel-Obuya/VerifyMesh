import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { authService } from '../services/authService';
import { SessionWarningModal } from '../components/common/SessionWarningModal';

const AuthContext = createContext(null);
const SYNC_CHANNEL_NAME = 'verifymesh_session_sync';
const HEARTBEAT_THROTTLE_MS = 60 * 1000;

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => authService.getStoredUser());
  const [token, setToken] = useState(() => authService.getStoredToken());
  const [session, setSession] = useState(() => authService.getStoredSession());
  const [isInitializing, setIsInitializing] = useState(true);
  const [sessionNotice, setSessionNotice] = useState(() => authService.getSessionNotice());
  const [showWarning, setShowWarning] = useState(false);
  const [warningRemainingSec, setWarningRemainingSec] = useState(120);
  const [isAbsoluteWarning, setIsAbsoluteWarning] = useState(false);
  const [isRenewing, setIsRenewing] = useState(false);

  const serverClockOffsetMsRef = useRef(0);
  const lastHeartbeatAtRef = useRef(0);
  const showWarningRef = useRef(false);
  const channelRef = useRef(null);
  const isLoggingOutRef = useRef(false);

  const updateClockOffset = useCallback((sess) => {
    if (sess?.server_time) {
      const serverMs = Date.parse(sess.server_time);
      if (!Number.isNaN(serverMs)) {
        serverClockOffsetMsRef.current = serverMs - Date.now();
      }
    }
  }, []);

  const broadcastSync = useCallback((type, payload = {}) => {
    const message = { type, payload, ts: Date.now() };
    try {
      if (channelRef.current) {
        channelRef.current.postMessage(message);
      }
    } catch {
      // Ignore BroadcastChannel errors
    }
    try {
      localStorage.setItem('verifymesh_session_sync_evt', JSON.stringify(message));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const applySessionUpdate = useCallback(
    (nextSession, shouldBroadcast = false) => {
      if (!nextSession) return;
      setSession(nextSession);
      authService.setStoredSession(nextSession);
      updateClockOffset(nextSession);
      setShowWarning(false);
      showWarningRef.current = false;
      if (shouldBroadcast) {
        broadcastSync('SESSION_UPDATED', { session: nextSession });
      }
    },
    [broadcastSync, updateClockOffset]
  );

  const forceClientLogout = useCallback(
    (noticeMessage = '', shouldBroadcast = true) => {
      if (isLoggingOutRef.current) return;
      isLoggingOutRef.current = true;
      const safeNotice = typeof noticeMessage === 'string' ? noticeMessage : '';
      authService.clearStoredAuth();
      if (safeNotice) {
        authService.setSessionNotice(safeNotice);
        setSessionNotice(safeNotice);
      }
      setUser(null);
      setToken(null);
      setSession(null);
      setShowWarning(false);
      showWarningRef.current = false;
      if (shouldBroadcast) {
        broadcastSync('LOGOUT', { notice: safeNotice });
      }
      setTimeout(() => {
        isLoggingOutRef.current = false;
      }, 500);
    },
    [broadcastSync]
  );

  // Initial token & session verification against backend
  useEffect(() => {
    const verifySession = async () => {
      const storedToken = authService.getStoredToken();
      if (storedToken) {
        try {
          const res = await authService.getCurrentUser();
          if (res?.user) {
            setUser(res.user);
            if (res.session) {
              applySessionUpdate(res.session, false);
            }
          }
        } catch (err) {
          forceClientLogout(err?.message || 'Your session has expired. Please sign in again.', false);
        }
      }
      setIsInitializing(false);
    };

    verifySession();
  }, [applySessionUpdate, forceClientLogout]);

  // Listen for 401 session-expired events from ApiClient
  useEffect(() => {
    const onApiSessionExpired = (evt) => {
      const msg = evt?.detail?.message || 'Your session has expired or been revoked. Please sign in again.';
      forceClientLogout(msg, true);
    };
    window.addEventListener('verifymesh:session-expired', onApiSessionExpired);
    return () => window.removeEventListener('verifymesh:session-expired', onApiSessionExpired);
  }, [forceClientLogout]);

  // Cross-tab synchronization via BroadcastChannel + localStorage fallback
  useEffect(() => {
    const handleSyncMessage = (msg) => {
      if (!msg?.type) return;
      if (msg.type === 'SESSION_UPDATED' && msg.payload?.session) {
        applySessionUpdate(msg.payload.session, false);
      } else if (msg.type === 'LOGOUT') {
        forceClientLogout(msg.payload?.notice || '', false);
      }
    };

    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channelRef.current = bc;
      bc.onmessage = (event) => handleSyncMessage(event.data);
    }

    const onStorage = (event) => {
      if (event.key === 'verifymesh_session_sync_evt' && event.newValue) {
        try {
          handleSyncMessage(JSON.parse(event.newValue));
        } catch {
          // Ignore malformed sync payload
        }
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      if (channelRef.current) {
        channelRef.current.close();
        channelRef.current = null;
      }
      window.removeEventListener('storage', onStorage);
    };
  }, [applySessionUpdate, forceClientLogout]);

  // Meaningful user interaction monitor (never fires on background polling)
  useEffect(() => {
    if (!user || !token) return undefined;

    const recordActivity = async () => {
      // If warning modal is already open, require explicit Stay Logged In / Log Out click
      if (showWarningRef.current) return;
      const now = Date.now();
      if (now - lastHeartbeatAtRef.current < HEARTBEAT_THROTTLE_MS) return;
      lastHeartbeatAtRef.current = now;

      try {
        const res = await authService.sendHeartbeat();
        if (res?.session) {
          applySessionUpdate(res.session, true);
        }
      } catch {
        // 401 handler in ApiClient handles expired/revoked sessions automatically
      }
    };

    const events = ['mousedown', 'keydown', 'touchstart', 'pointerdown'];
    events.forEach((evt) => window.addEventListener(evt, recordActivity, { passive: true }));
    return () => {
      events.forEach((evt) => window.removeEventListener(evt, recordActivity));
    };
  }, [user, token, applySessionUpdate]);

  // 1-second authoritative countdown & warning/auto-logout timer
  useEffect(() => {
    if (!user || !token || !session?.inactivity_expires_at || !session?.absolute_expires_at) {
      setShowWarning(false);
      showWarningRef.current = false;
      return undefined;
    }

    const tick = () => {
      const nowServerMs = Date.now() + serverClockOffsetMsRef.current;
      const inactMs = Date.parse(session.inactivity_expires_at);
      const absMs = Date.parse(session.absolute_expires_at);
      if (Number.isNaN(inactMs) || Number.isNaN(absMs)) return;

      const secInact = Math.floor((inactMs - nowServerMs) / 1000);
      const secAbs = Math.floor((absMs - nowServerMs) / 1000);
      const effectiveSec = Math.min(secInact, secAbs);
      const leadSec = Number(session.warning_lead_seconds || 120);

      if (effectiveSec <= 0) {
        const reason =
          secAbs <= 0
            ? 'Your 8-hour maximum session lifetime has expired. Please sign in again.'
            : 'Your session expired due to inactivity. Please sign in again.';
        authService.logout().finally(() => {
          forceClientLogout(reason, true);
        });
        return;
      }

      if (effectiveSec <= leadSec) {
        setWarningRemainingSec(effectiveSec);
        setIsAbsoluteWarning(secAbs <= secInact);
        setShowWarning(true);
        showWarningRef.current = true;
      } else if (showWarningRef.current) {
        setShowWarning(false);
        showWarningRef.current = false;
      }
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [user, token, session, forceClientLogout]);

  const handleStayLoggedIn = async () => {
    setIsRenewing(true);
    try {
      const res = await authService.renewSession();
      if (res?.session) {
        lastHeartbeatAtRef.current = Date.now();
        applySessionUpdate(res.session, true);
      }
    } catch (err) {
      forceClientLogout(err?.message || 'Unable to renew session. Please sign in again.', true);
    } finally {
      setIsRenewing(false);
    }
  };

  const login = async ({ identifier, password, rememberMe }) => {
    const res = await authService.login({ identifier, password, rememberMe });
    if (res?.user && res?.token) {
      setUser(res.user);
      setToken(res.token);
      setSessionNotice('');
      authService.setSessionNotice('');
      if (res.session) {
        lastHeartbeatAtRef.current = Date.now();
        applySessionUpdate(res.session, true);
      }
    }
    return res;
  };

  const loginWithGoogle = async (credential) => {
    const res = await authService.googleLogin(credential);
    if (res?.user && res?.token) {
      setUser(res.user);
      setToken(res.token);
      setSessionNotice('');
      authService.setSessionNotice('');
      if (res.session) {
        lastHeartbeatAtRef.current = Date.now();
        applySessionUpdate(res.session, true);
      }
    }
    return res;
  };

  const logout = async (noticeMessage = '') => {
    const safeNotice = typeof noticeMessage === 'string' ? noticeMessage : '';
    await authService.logout();
    forceClientLogout(safeNotice, true);
  };

  const clearSessionNotice = () => {
    setSessionNotice('');
    authService.setSessionNotice('');
  };

  const forgotPassword = async (email) => {
    return authService.forgotPassword(email);
  };

  const value = {
    user,
    token,
    session,
    role: user?.role || null,
    isAuthenticated: Boolean(user && token),
    isInitializing,
    sessionNotice,
    clearSessionNotice,
    login,
    loginWithGoogle,
    logout,
    forgotPassword,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
      <SessionWarningModal
        isOpen={Boolean(user && token && showWarning)}
        remainingSeconds={warningRemainingSec}
        isAbsoluteWarning={isAbsoluteWarning}
        isRenewing={isRenewing}
        onStayLoggedIn={handleStayLoggedIn}
        onLogout={() => logout('You have been logged out.')}
      />
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
