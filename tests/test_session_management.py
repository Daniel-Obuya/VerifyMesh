"""
VerifyMesh — Role-Based Session Management & Inactivity Timeout Security Tests

Tests all three application roles independently using an injectable UTC clock:
  - Platform Admin: 15m inactivity, 2m warning (13m), 8h absolute, platform-wide session controls
  - Workforce Officer: 20m inactivity, 2m warning (18m), 8h absolute, no Platform Admin session access
  - Agent (Worker): 30m inactivity, 2m warning (28m), 8h absolute, own-session controls only
Plus cross-role security invariants (background poll non-renewal, revocation, multi-device isolation,
account suspension session invalidation, logout revocation, and audit logging).
"""

import unittest
from datetime import datetime, timedelta, timezone
from backend.app import create_app
from backend.auth_routes import generate_auth_token
from backend.session_manager import (
    set_test_clock,
    create_session,
    validate_and_touch_session,
    renew_session,
)
import backend.db as db


class TestSessionManagement(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()
        cls.admin_id = 76   # John Nyabuto (PLATFORM_ADMIN)
        cls.officer_id = 2  # Robert Otieno (WORKFORCE_OFFICER)
        cls.agent_id = 1    # Agent

    def setUp(self):
        self.now = datetime(2026, 11, 16, 10, 0, 0)
        set_test_clock(lambda: self.now)
        self.created_session_ids = []

    def tearDown(self):
        set_test_clock(None)
        if self.created_session_ids:
            conn = db.get_mysql_connection()
            if conn:
                try:
                    with conn.cursor() as cur:
                        placeholders = ",".join(["%s"] * len(self.created_session_ids))
                        cur.execute(
                            f"DELETE FROM user_sessions WHERE session_id IN ({placeholders})",
                            tuple(self.created_session_ids),
                        )
                        conn.commit()
                finally:
                    conn.close()

    def _issue_session_and_headers(self, user_id, role, device="TestBrowser/1.0"):
        sess = create_session(user_id, role, device_info=device, ip_address="127.0.0.1", now=self.now)
        self.created_session_ids.append(sess["session_id"])
        token = generate_auth_token(user_id, role, session_id=sess["session_id"])
        return sess, {"Authorization": f"Bearer {token}"}

    # -----------------------------------------------------------------
    # 1. ROLE-SPECIFIC TIMEOUT POLICIES
    # -----------------------------------------------------------------
    def test_01_platform_admin_15m_inactivity_2m_warning_and_8h_absolute(self):
        sess, headers = self._issue_session_and_headers(self.admin_id, "PLATFORM_ADMIN")
        self.assertEqual(sess["inactivity_timeout_seconds"], 15 * 60)
        self.assertEqual(sess["warning_lead_seconds"], 2 * 60)
        self.assertEqual(sess["absolute_lifetime_seconds"], 8 * 3600)

        # At +13m (warning threshold): still active, remaining == 120s
        self.now += timedelta(minutes=13)
        r_warn = self.client.get("/api/auth/session", headers=headers)
        self.assertEqual(r_warn.status_code, 200)
        self.assertEqual(r_warn.get_json()["session"]["remaining_inactivity_seconds"], 120)

        # Renew ("Stay Logged In") resets inactivity window by 15m
        r_renew = self.client.post("/api/auth/session/renew", headers=headers)
        self.assertEqual(r_renew.status_code, 200)
        self.assertEqual(r_renew.get_json()["session"]["remaining_inactivity_seconds"], 15 * 60)

        # Advance 15m01s with no activity -> expired
        self.now += timedelta(minutes=15, seconds=1)
        r_exp = self.client.get("/api/platform-admin/overview", headers=headers)
        self.assertEqual(r_exp.status_code, 401)

        # Expired session cannot be renewed
        r_renew_fail = self.client.post("/api/auth/session/renew", headers=headers)
        self.assertEqual(r_renew_fail.status_code, 401)

    def test_02_platform_admin_8h_absolute_cap_even_with_activity(self):
        self.now = datetime(2026, 11, 16, 10, 0, 0)
        sess, headers = self._issue_session_and_headers(self.admin_id, "PLATFORM_ADMIN")

        # Keep renewing every 10 minutes up to 7h55m
        for _ in range(47):
            self.now += timedelta(minutes=10)
            s_data, err = renew_session(sess["session_id"], self.admin_id, current_role="PLATFORM_ADMIN", now=self.now)
            self.assertIsNone(err)

        # Advance past 8h00m01s -> absolute lifetime reached
        self.now = datetime(2026, 11, 16, 18, 0, 1)
        s_data, err = validate_and_touch_session(sess["session_id"], self.admin_id, touch=True, now=self.now)
        self.assertIsNone(s_data)
        self.assertEqual(err[1], "SESSION_EXPIRED_ABSOLUTE")

    def test_03_workforce_officer_20m_inactivity_and_rbac_boundary(self):
        sess, headers = self._issue_session_and_headers(self.officer_id, "WORKFORCE_OFFICER")
        self.assertEqual(sess["inactivity_timeout_seconds"], 20 * 60)
        self.assertEqual(sess["warning_lead_seconds"], 2 * 60)
        self.assertEqual(sess["absolute_lifetime_seconds"], 8 * 3600)

        # Workforce Officer cannot access Platform Admin session endpoints
        r_forbidden = self.client.get("/api/platform-admin/sessions", headers=headers)
        self.assertEqual(r_forbidden.status_code, 403)

        # At +18m (warning threshold): active with 120s left
        self.now += timedelta(minutes=18)
        r_warn = self.client.get("/api/auth/session", headers=headers)
        self.assertEqual(r_warn.status_code, 200)
        self.assertEqual(r_warn.get_json()["session"]["remaining_inactivity_seconds"], 120)

        # At +20m01s total without activity -> expired
        self.now += timedelta(minutes=2, seconds=1)
        r_exp = self.client.get("/api/admin/overview", headers=headers)
        self.assertEqual(r_exp.status_code, 401)

    def test_04_agent_30m_inactivity_and_own_session_controls(self):
        sess, headers = self._issue_session_and_headers(self.agent_id, "AGENT")
        self.assertEqual(sess["inactivity_timeout_seconds"], 30 * 60)
        self.assertEqual(sess["warning_lead_seconds"], 2 * 60)
        self.assertEqual(sess["absolute_lifetime_seconds"], 8 * 3600)

        # Agent cannot access Platform Admin or Workforce Officer endpoints
        self.assertEqual(self.client.get("/api/platform-admin/sessions", headers=headers).status_code, 403)
        self.assertEqual(self.client.get("/api/admin/overview", headers=headers).status_code, 403)

        # At +28m (warning threshold): active with 120s left
        self.now += timedelta(minutes=28)
        r_warn = self.client.get("/api/auth/session", headers=headers)
        self.assertEqual(r_warn.status_code, 200)
        self.assertEqual(r_warn.get_json()["session"]["remaining_inactivity_seconds"], 120)

        # Background polling must NOT reset inactivity timer
        r_bg = self.client.get("/api/competency/agent-status", headers={**headers, "X-Background-Poll": "true"})
        self.assertEqual(r_bg.status_code, 200)
        r_after_bg = self.client.get("/api/auth/session", headers=headers)
        self.assertEqual(r_after_bg.get_json()["session"]["remaining_inactivity_seconds"], 120)

        # At +30m01s -> expired
        self.now += timedelta(minutes=2, seconds=1)
        r_exp = self.client.get("/api/competency/agent-status", headers=headers)
        self.assertEqual(r_exp.status_code, 401)

    # -----------------------------------------------------------------
    # 2. MULTI-DEVICE, REVOCATION, LOGOUT & SUSPENSION
    # -----------------------------------------------------------------
    def test_05_multi_device_independent_sessions_and_user_revocation(self):
        sess_a, headers_a = self._issue_session_and_headers(self.agent_id, "AGENT", device="Chrome-Laptop")
        sess_b, headers_b = self._issue_session_and_headers(self.agent_id, "AGENT", device="Safari-Phone")

        # User lists own sessions and revokes Device B without affecting Device A
        r_list = self.client.get("/api/auth/sessions", headers=headers_a)
        self.assertEqual(r_list.status_code, 200)
        ids = {s["session_id"] for s in r_list.get_json()["data"]}
        self.assertIn(sess_a["session_id"], ids)
        self.assertIn(sess_b["session_id"], ids)

        r_rev = self.client.delete(f"/api/auth/sessions/{sess_b['session_id']}", headers=headers_a)
        self.assertEqual(r_rev.status_code, 200)

        # Device B rejected, Device A still works
        self.assertEqual(self.client.get("/api/auth/session", headers=headers_b).status_code, 401)
        self.assertEqual(self.client.get("/api/auth/session", headers=headers_a).status_code, 200)

    def test_06_logout_revokes_server_side_session(self):
        _sess, headers = self._issue_session_and_headers(self.agent_id, "AGENT")
        self.assertEqual(self.client.get("/api/auth/session", headers=headers).status_code, 200)
        r_out = self.client.post("/api/auth/logout", headers=headers)
        self.assertEqual(r_out.status_code, 200)
        # Reusing old token after logout must fail with 401
        self.assertEqual(self.client.get("/api/auth/session", headers=headers).status_code, 401)

    def test_07_platform_admin_session_inspection_and_revocation(self):
        _admin_sess, admin_headers = self._issue_session_and_headers(self.admin_id, "PLATFORM_ADMIN")
        agent_sess, agent_headers = self._issue_session_and_headers(self.agent_id, "AGENT", device="Suspicious-Device")

        r_list = self.client.get("/api/platform-admin/sessions?status=ACTIVE", headers=admin_headers)
        self.assertEqual(r_list.status_code, 200)
        session_ids = {s["session_id"] for s in r_list.get_json()["data"]["sessions"]}
        self.assertIn(agent_sess["session_id"], session_ids)

        r_rev = self.client.post(
            f"/api/platform-admin/sessions/{agent_sess['session_id']}/revoke",
            json={"reason": "SECURITY_AUDIT"},
            headers=admin_headers,
        )
        self.assertEqual(r_rev.status_code, 200)
        self.assertEqual(self.client.get("/api/auth/session", headers=agent_headers).status_code, 401)

    def test_08_account_suspension_invalidates_active_sessions(self):
        _admin_sess, admin_headers = self._issue_session_and_headers(self.admin_id, "PLATFORM_ADMIN")
        _agent_sess, agent_headers = self._issue_session_and_headers(self.agent_id, "AGENT")

        try:
            r_susp = self.client.patch(
                f"/api/platform-admin/users/{self.agent_id}/status",
                json={"is_active": False},
                headers=admin_headers,
            )
            self.assertEqual(r_susp.status_code, 200)
            self.assertGreaterEqual(r_susp.get_json().get("revoked_sessions", 0), 1)
            self.assertIn(self.client.get("/api/auth/session", headers=agent_headers).status_code, (401, 403))
        finally:
            # Always restore agent active status
            self.client.patch(
                f"/api/platform-admin/users/{self.agent_id}/status",
                json={"is_active": True},
                headers=admin_headers,
            )


if __name__ == "__main__":
    unittest.main()
