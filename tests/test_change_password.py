"""
VerifyMesh — Authenticated Change Password & Session Revocation Tests
"""

import unittest
from werkzeug.security import generate_password_hash
from backend.app import create_app
from backend.auth_routes import generate_auth_token
from backend.session_manager import create_session
import backend.db as db


class TestChangePassword(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()

    def setUp(self):
        self.user_id = None
        self.session_ids = []
        self.email = "chpwd_test_user@verifymesh.io"
        conn = db.get_mysql_connection()
        if not conn:
            self.skipTest("MySQL unavailable")
        try:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM users WHERE email = %s", (self.email,))
                cur.execute(
                    """
                    INSERT INTO users (full_name, email, password_hash, role, is_active, email_verified, created_at)
                    VALUES ('Change Pwd Test', %s, %s, 'AGENT', 1, 1, NOW())
                    """,
                    (self.email, generate_password_hash("OldPass123")),
                )
                self.user_id = cur.lastrowid
                conn.commit()
        finally:
            conn.close()

    def tearDown(self):
        conn = db.get_mysql_connection()
        if conn:
            try:
                with conn.cursor() as cur:
                    if self.user_id:
                        cur.execute("DELETE FROM user_sessions WHERE user_id = %s", (self.user_id,))
                        cur.execute("DELETE FROM audit_logs WHERE user_id = %s", (self.user_id,))
                        cur.execute("DELETE FROM users WHERE user_id = %s", (self.user_id,))
                        conn.commit()
            finally:
                conn.close()

    def _new_session_headers(self, device):
        sess = create_session(self.user_id, "AGENT", device_info=device, ip_address="127.0.0.1")
        self.session_ids.append(sess["session_id"])
        token = generate_auth_token(self.user_id, "AGENT", session_id=sess["session_id"])
        return sess, {"Authorization": f"Bearer {token}"}

    def test_01_validation_and_wrong_current_password(self):
        _s, headers = self._new_session_headers("Laptop")

        # Mismatched passwords
        r1 = self.client.post(
            "/api/auth/change-password",
            json={"current_password": "OldPass123", "new_password": "NewPass456", "confirm_password": "Other"},
            headers=headers,
        )
        self.assertEqual(r1.status_code, 400)

        # Missing digit
        r2 = self.client.post(
            "/api/auth/change-password",
            json={"current_password": "OldPass123", "new_password": "OnlyLetters", "confirm_password": "OnlyLetters"},
            headers=headers,
        )
        self.assertEqual(r2.status_code, 400)

        # Wrong current password
        r3 = self.client.post(
            "/api/auth/change-password",
            json={"current_password": "WrongPassword1", "new_password": "NewPass456", "confirm_password": "NewPass456"},
            headers=headers,
        )
        self.assertEqual(r3.status_code, 401)

    def test_02_change_password_revokes_other_sessions_and_updates_login(self):
        _s1, headers_laptop = self._new_session_headers("Laptop")
        _s2, headers_phone = self._new_session_headers("Phone")

        r = self.client.post(
            "/api/auth/change-password",
            json={
                "current_password": "OldPass123",
                "new_password": "NewPass456",
                "confirm_password": "NewPass456",
                "sign_out_all_devices": False,
            },
            headers=headers_laptop,
        )
        self.assertEqual(r.status_code, 200)
        body = r.get_json()
        self.assertTrue(body["success"])
        self.assertGreaterEqual(body["revoked_sessions"], 1)

        # Phone session was revoked; Laptop session remains active
        self.assertEqual(self.client.get("/api/auth/session", headers=headers_phone).status_code, 401)
        self.assertEqual(self.client.get("/api/auth/session", headers=headers_laptop).status_code, 200)

        # Old password rejected, new password accepted
        r_old_login = self.client.post("/api/auth/login", json={"email": self.email, "password": "OldPass123"})
        self.assertEqual(r_old_login.status_code, 401)
        r_new_login = self.client.post("/api/auth/login", json={"email": self.email, "password": "NewPass456"})
        self.assertEqual(r_new_login.status_code, 200)

    def test_03_sign_out_all_devices_also_revokes_current_session(self):
        _s1, headers_laptop = self._new_session_headers("Laptop")
        r = self.client.post(
            "/api/auth/change-password",
            json={
                "current_password": "OldPass123",
                "new_password": "NewPass789",
                "confirm_password": "NewPass789",
                "sign_out_all_devices": True,
            },
            headers=headers_laptop,
        )
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.get_json()["signed_out_current"])
        self.assertEqual(self.client.get("/api/auth/session", headers=headers_laptop).status_code, 401)


if __name__ == "__main__":
    unittest.main()
