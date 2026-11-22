import { api } from './api';

export const authService = {
  /**
   * Send login credentials to Flask authentication endpoint
   * @param {Object} credentials - { identifier, password, rememberMe }
   * @returns {Promise<Object>} - { success, token, user, message }
   */
  async login({ identifier, password, rememberMe = false }) {
    const data = await api.post('/auth/login', {
      email: identifier,
      identifier,
      password,
      rememberMe,
    });

    if (data?.token) {
      if (rememberMe) {
        localStorage.setItem('verifymesh_token', data.token);
        localStorage.setItem('verifymesh_user', JSON.stringify(data.user));
        if (data.session) localStorage.setItem('verifymesh_session', JSON.stringify(data.session));
        localStorage.setItem('verifymesh_remember', 'true');
        sessionStorage.removeItem('verifymesh_token');
        sessionStorage.removeItem('verifymesh_user');
        sessionStorage.removeItem('verifymesh_session');
      } else {
        sessionStorage.setItem('verifymesh_token', data.token);
        sessionStorage.setItem('verifymesh_user', JSON.stringify(data.user));
        if (data.session) sessionStorage.setItem('verifymesh_session', JSON.stringify(data.session));
        localStorage.removeItem('verifymesh_token');
        localStorage.removeItem('verifymesh_user');
        localStorage.removeItem('verifymesh_session');
        localStorage.removeItem('verifymesh_remember');
      }
      sessionStorage.removeItem('verifymesh_session_notice');
    }

    return data;
  },

  /**
   * Request password reset instructions
   * @param {string} email
   * @returns {Promise<Object>}
   */
  async forgotPassword(email) {
    return api.post('/auth/forgot-password', { email });
  },

  async verifyResetCode({ email, code }) {
    return api.post('/auth/verify-reset-code', { email, code });
  },

  async resetPassword({ resetToken, email, code, newPassword, confirmPassword }) {
    return api.post('/auth/reset-password', {
      reset_token: resetToken,
      email,
      code,
      new_password: newPassword,
      confirm_password: confirmPassword,
    });
  },

  /**
   * Verify token and fetch current user profile
   * @returns {Promise<Object>}
   */
  async getCurrentUser() {
    return api.get('/auth/me');
  },

  clearStoredAuth() {
    localStorage.removeItem('verifymesh_token');
    localStorage.removeItem('verifymesh_user');
    localStorage.removeItem('verifymesh_session');
    localStorage.removeItem('verifymesh_remember');
    sessionStorage.removeItem('verifymesh_token');
    sessionStorage.removeItem('verifymesh_user');
    sessionStorage.removeItem('verifymesh_session');
  },

  /**
   * Clear active session credentials and revoke server-side session
   */
  async logout() {
    try {
      await api.post('/auth/logout', {});
    } catch {
      // Ignore network errors during logout
    } finally {
      this.clearStoredAuth();
    }
  },

  async getSessionStatus() {
    return api.get('/auth/session', { background: true });
  },

  async sendHeartbeat() {
    return api.post('/auth/session/heartbeat', {});
  },

  async renewSession() {
    return api.post('/auth/session/renew', {});
  },

  async getMySessions() {
    return api.get('/auth/sessions');
  },

  async revokeMySession(sessionId) {
    return api.delete(`/auth/sessions/${sessionId}`);
  },

  async revokeOtherSessions() {
    return api.post('/auth/sessions/revoke-others', {});
  },

  async changePassword({ currentPassword, newPassword, confirmPassword, signOutAllDevices = false }) {
    return api.post('/auth/change-password', {
      current_password: currentPassword,
      new_password: newPassword,
      confirm_password: confirmPassword,
      sign_out_all_devices: signOutAllDevices,
    });
  },

  getStoredSession() {
    const str = localStorage.getItem('verifymesh_session') || sessionStorage.getItem('verifymesh_session');
    try {
      return str ? JSON.parse(str) : null;
    } catch {
      return null;
    }
  },

  setStoredSession(session) {
    if (!session) return;
    if (localStorage.getItem('verifymesh_token')) {
      localStorage.setItem('verifymesh_session', JSON.stringify(session));
    } else if (sessionStorage.getItem('verifymesh_token')) {
      sessionStorage.setItem('verifymesh_session', JSON.stringify(session));
    }
  },

  setSessionNotice(message) {
    if (message) {
      sessionStorage.setItem('verifymesh_session_notice', message);
    } else {
      sessionStorage.removeItem('verifymesh_session_notice');
    }
  },

  getSessionNotice() {
    return sessionStorage.getItem('verifymesh_session_notice') || '';
  },

  /**
   * Retrieve cached user from browser storage
   */
  getStoredUser() {
    const userStr = localStorage.getItem('verifymesh_user') || sessionStorage.getItem('verifymesh_user');
    try {
      return userStr ? JSON.parse(userStr) : null;
    } catch {
      return null;
    }
  },

  /**
   * Retrieve cached token
   */
  getStoredToken() {
    return localStorage.getItem('verifymesh_token') || sessionStorage.getItem('verifymesh_token');
  },

  /**
   * Authenticate using Google ID token
   * @param {string} credential - Google ID token from @react-oauth/google
   * @returns {Promise<Object>} - { success, token, user, message }
   */
  async googleLogin(credential) {
    const data = await api.post('/auth/google', { credential });
    if (data?.token) {
      localStorage.setItem('verifymesh_token', data.token);
      localStorage.setItem('verifymesh_user', JSON.stringify(data.user));
      if (data.session) localStorage.setItem('verifymesh_session', JSON.stringify(data.session));
      localStorage.setItem('verifymesh_remember', 'true');
      sessionStorage.removeItem('verifymesh_token');
      sessionStorage.removeItem('verifymesh_user');
      sessionStorage.removeItem('verifymesh_session');
      sessionStorage.removeItem('verifymesh_session_notice');
    }
    return data;
  },
};
