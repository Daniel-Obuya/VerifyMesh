-- Migration 021: Non-Destructive Task Specification Enhancements
-- Extends `tasks` with structured opportunity specification columns and expanded compensation types,
-- and adds nullable per-task `passing_score` override on `task_assessment_topics`.
-- Preserves all existing task records, IDs, requirements, and applications.

ALTER TABLE `tasks`
  ADD COLUMN `employer_name` VARCHAR(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `task_name`,
  ADD COLUMN `role_purpose` TEXT COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `description`,
  ADD COLUMN `intended_outcome` TEXT COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `role_purpose`,
  ADD COLUMN `target_stakeholders` VARCHAR(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `intended_outcome`,
  ADD COLUMN `responsibilities_json` JSON DEFAULT NULL AFTER `target_stakeholders`,
  ADD COLUMN `deliverables_json` JSON DEFAULT NULL AFTER `deliverables`,
  ADD COLUMN `skills_specification_json` JSON DEFAULT NULL AFTER `required_skills`,
  ADD COLUMN `tools_resources_json` JSON DEFAULT NULL AFTER `skills_specification_json`,
  ADD COLUMN `working_hours` VARCHAR(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `location`,
  ADD COLUMN `start_date` DATE DEFAULT NULL AFTER `expected_duration`,
  ADD COLUMN `work_conditions` TEXT COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `start_date`,
  MODIFY COLUMN `payment_type` ENUM('Hourly','Fixed Budget','Daily','Task-Based') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Fixed Budget',
  ADD COLUMN `compensation_amount` DECIMAL(10,2) DEFAULT NULL AFTER `fixed_budget`,
  ADD COLUMN `payment_terms` VARCHAR(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `compensation_amount`,
  ADD COLUMN `payment_frequency` VARCHAR(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `payment_terms`;

ALTER TABLE `task_assessment_topics`
  ADD COLUMN `passing_score` DECIMAL(5,2) DEFAULT NULL AFTER `is_mandatory`;
