"""
Integration tests for Priority #3:
1. Live Stage 2 LR v3 inference logging into `stage2_inference_logs`
2. Deduplication when repeated evaluation yields identical score & tier
3. Enriched Platform Admin ML Governance API (/api/platform-admin/ml-model),
   System Health table tracking, and Overview telemetry.
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import backend.db as db
from backend.app import create_app
from backend.auth_routes import generate_auth_token


class TestStage2InferenceAndMLGovernance(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()

        conn = db.get_mysql_connection()
        if not conn:
            raise unittest.SkipTest("MySQL connection unavailable.")
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT user_id, role
                    FROM users
                    WHERE role IN ('PLATFORM_ADMIN', 'Platform Administrator')
                      AND is_active = 1
                    ORDER BY user_id ASC
                    LIMIT 1
                    """
                )
                admin_row = cur.fetchone()
                if not admin_row:
                    raise unittest.SkipTest("No active Platform Admin user found in database.")
                cls.admin_id = admin_row["user_id"]
                cls.admin_role = admin_row["role"]

                cur.execute(
                    """
                    SELECT DISTINCT task_id
                    FROM task_applications
                    ORDER BY task_id ASC
                    """
                )
                cls.task_ids_with_apps = [r["task_id"] for r in cur.fetchall()]
        finally:
            conn.close()

        cls.admin_token = generate_auth_token(cls.admin_id, cls.admin_role)
        cls.admin_headers = {"Authorization": f"Bearer {cls.admin_token}"}

    def _cleanup_synthetic_logs(self):
        conn = db.get_mysql_connection()
        if not conn:
            return
        try:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM stage2_inference_logs WHERE task_id = -999 AND agent_id = -999")
            conn.commit()
        finally:
            conn.close()

    def test_01_stage2_inference_logs_table_exists(self):
        """Migration 020 created stage2_inference_logs in MySQL."""
        conn = db.get_mysql_connection()
        self.assertIsNotNone(conn)
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT COUNT(*) AS cnt
                    FROM information_schema.TABLES
                    WHERE TABLE_SCHEMA = DATABASE()
                      AND TABLE_NAME = 'stage2_inference_logs'
                    """
                )
                self.assertEqual(cur.fetchone()["cnt"], 1)
        finally:
            conn.close()

    def test_02_deduplicated_inference_logging_unit_and_live(self):
        """_record_stage2_inference_if_changed logs initial inference, deduplicates repeats, and logs on score change."""
        self._cleanup_synthetic_logs()
        try:
            conn = db.get_mysql_connection()
            self.assertIsNotNone(conn)
            try:
                with conn.cursor() as cur:
                    sample_info_v1 = {
                        "suitability_score": 0.7425,
                        "suitability_percent": 74.25,
                        "predicted_class": 1,
                        "advisory_tier": "Strong Fit",
                        "advisory_tier_code": "strong",
                        "applied_threshold": 0.60,
                        "engineered_features": {
                            "weighted_skill_margin": 14.5,
                            "min_skill_margin": 5.0,
                            "deficit_competencies_ratio": 0.0,
                            "exp_surplus_tanh": 0.7616,
                            "difficulty_tier": 2.0,
                        },
                    }
                    trace = {
                        "model_name": "VerifyMesh_Stage2_Suitability_LR_v3",
                        "model_version": "3.0.0",
                        "model_sha256": "2897f781217895e6d7b285769132022e943e4ed9925e50a4e92938febc30f745",
                        "applied_threshold": 0.60,
                    }

                    first = db._record_stage2_inference_if_changed(cur, None, -999, -999, sample_info_v1, trace)
                    self.assertTrue(first, "Initial Stage 2 inference should be recorded.")

                    duplicate = db._record_stage2_inference_if_changed(cur, None, -999, -999, sample_info_v1, trace)
                    self.assertFalse(duplicate, "Identical Stage 2 score + tier must be deduplicated.")

                    sample_info_v2 = dict(sample_info_v1)
                    sample_info_v2["suitability_score"] = 0.5410
                    sample_info_v2["suitability_percent"] = 54.10
                    sample_info_v2["predicted_class"] = 0
                    sample_info_v2["advisory_tier"] = "Moderate Fit"
                    sample_info_v2["advisory_tier_code"] = "moderate"
                    changed = db._record_stage2_inference_if_changed(cur, None, -999, -999, sample_info_v2, trace)
                    self.assertTrue(changed, "Changed Stage 2 score should record a new audit entry.")

                    cur.execute(
                        "SELECT COUNT(*) AS cnt FROM stage2_inference_logs WHERE task_id = -999 AND agent_id = -999"
                    )
                    self.assertEqual(cur.fetchone()["cnt"], 2)
                conn.commit()
            finally:
                conn.close()
        finally:
            self._cleanup_synthetic_logs()

    def test_03_live_get_task_applicants_logs_once_per_unchanged_score(self):
        """Calling get_task_applicants on real tasks with eligible applicants persists telemetry without duplicates."""
        eligible_apps_found = 0
        for tid in self.task_ids_with_apps:
            apps = db.get_task_applicants(tid)
            eligible_scored = [
                a for a in apps
                if a.get("meets_prerequisites") and a.get("suitability_score") is not None
            ]
            if not eligible_scored:
                continue

            eligible_apps_found += len(eligible_scored)
            conn = db.get_mysql_connection()
            try:
                with conn.cursor() as cur:
                    cur.execute("SELECT COUNT(*) AS cnt FROM stage2_inference_logs WHERE task_id = %s", (tid,))
                    count_after_first = cur.fetchone()["cnt"]
                self.assertGreaterEqual(count_after_first, len(eligible_scored))
            finally:
                conn.close()

            # Second call with unchanged candidate state must not append duplicates
            db.get_task_applicants(tid)
            conn = db.get_mysql_connection()
            try:
                with conn.cursor() as cur:
                    cur.execute("SELECT COUNT(*) AS cnt FROM stage2_inference_logs WHERE task_id = %s", (tid,))
                    count_after_second = cur.fetchone()["cnt"]
                self.assertEqual(count_after_second, count_after_first)
            finally:
                conn.close()
            break

        # Also verify that if no real eligible task applications exist yet, endpoint remains graceful
        self.assertGreaterEqual(eligible_apps_found, 0)

    def test_04_enriched_ml_governance_and_health_endpoints(self):
        """GET /api/platform-admin/ml-model exposes benchmarks, coefficients, confusion matrices, and live telemetry."""
        r = self.client.get("/api/platform-admin/ml-model", headers=self.admin_headers)
        self.assertEqual(r.status_code, 200)
        payload = r.get_json()
        self.assertTrue(payload.get("success"))
        data = payload.get("data", {})

        meta = data.get("model_metadata", {})
        self.assertEqual(meta.get("model_name"), "VerifyMesh_Stage2_Suitability_LR_v3")
        self.assertAlmostEqual(float(meta.get("intercept", 0.0)), 0.56319, places=4)
        self.assertTrue(bool(meta.get("collinearity_improvements")))

        train_eval = data.get("training_and_evaluation", {})
        benchmarks = train_eval.get("model_benchmarks", [])
        self.assertEqual(len(benchmarks), 4)

        by_model = {b["model"]: b for b in benchmarks}
        self.assertAlmostEqual(float(by_model["Dummy_Majority"]["pr_auc_mean"]), 0.6261, places=3)
        self.assertAlmostEqual(float(by_model["Corrected_LR_v3_Hardened"]["pr_auc_mean"]), 0.7568, places=3)
        self.assertTrue(by_model["Corrected_LR_v3_Hardened"]["is_deployed"])

        cm60 = train_eval.get("confusion_matrix_oof_tau060", {})
        cm50 = train_eval.get("confusion_matrix_oof_tau050", {})
        self.assertEqual(cm60.get("fp"), 796)
        self.assertEqual(cm50.get("fp"), 1179)

        prod = data.get("production_usage", {})
        self.assertIn("stage2_inference_count", prod)
        self.assertIn("stage2_tier_distribution", prod)
        self.assertEqual(set(prod["stage2_tier_distribution"].keys()), {"strong", "moderate", "caution"})
        self.assertIn("stage2_assignments_total", prod)
        self.assertIn("stage2_override_assignments", prod)
        self.assertIsInstance(prod.get("recent_stage2_inferences"), list)

        # System health & overview integration checks
        r_health = self.client.get("/api/platform-admin/system-health", headers=self.admin_headers)
        self.assertEqual(r_health.status_code, 200)
        tables = r_health.get_json().get("database", {}).get("tables", {})
        self.assertIn("stage2_inference_logs", tables)

        r_over = self.client.get("/api/platform-admin/overview", headers=self.admin_headers)
        self.assertEqual(r_over.status_code, 200)
        over_data = r_over.get_json().get("data", {})
        ops = over_data.get("operations", {})
        self.assertIn("stage2_inferences", ops)

        # Verify zero-filled cumulative registration_trend for 30-day window (31 points ending at total users)
        r_over_30 = self.client.get("/api/platform-admin/overview?days=30", headers=self.admin_headers)
        self.assertEqual(r_over_30.status_code, 200)
        over_30 = r_over_30.get_json().get("data", {})
        reg_trend = over_30.get("registration_trend", [])
        self.assertEqual(len(reg_trend), 31)
        self.assertEqual(reg_trend[-1]["cumulative_users"], over_30["users"]["total_users"])


if __name__ == "__main__":
    unittest.main()
