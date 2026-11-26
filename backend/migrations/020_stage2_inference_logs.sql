-- Migration 020: Live Stage 2 LR v3 Inference Audit Logging
-- Stores evaluated Stage 2 task suitability scores and 5-feature snapshots
-- without foreign key locks so operational assignment transactions never contend.

CREATE TABLE IF NOT EXISTS `stage2_inference_logs` (
  `inference_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `application_id` INT DEFAULT NULL,
  `task_id` INT NOT NULL,
  `agent_id` INT NOT NULL,
  `model_name` VARCHAR(120) NOT NULL,
  `model_version` VARCHAR(32) NOT NULL,
  `model_sha256` CHAR(64) DEFAULT NULL,
  `suitability_score` DECIMAL(6,4) NOT NULL,
  `suitability_percent` DECIMAL(5,2) NOT NULL,
  `predicted_class` TINYINT(1) NOT NULL,
  `advisory_tier` VARCHAR(64) NOT NULL,
  `advisory_tier_code` VARCHAR(32) NOT NULL,
  `applied_threshold` DECIMAL(4,2) NOT NULL DEFAULT 0.60,
  `feature_snapshot_json` JSON DEFAULT NULL,
  `evaluated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`inference_id`),
  KEY `idx_stage2_inf_app_model` (`application_id`, `model_version`, `evaluated_at`),
  KEY `idx_stage2_inf_task_agent` (`task_id`, `agent_id`),
  KEY `idx_stage2_inf_tier` (`advisory_tier_code`, `evaluated_at`),
  KEY `idx_stage2_inf_eval_at` (`evaluated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
