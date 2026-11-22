-- Migration 013: Add optional Post-Shortlist Live Verification columns to task_applications
ALTER TABLE `task_applications`
  ADD COLUMN `live_check_status` ENUM('NOT_REQUESTED', 'SCHEDULED', 'PASSED', 'FAILED') NOT NULL DEFAULT 'NOT_REQUESTED' AFTER `notes`,
  ADD COLUMN `live_check_scheduled_at` DATETIME NULL AFTER `live_check_status`,
  ADD COLUMN `live_check_meeting_url` VARCHAR(512) NULL AFTER `live_check_scheduled_at`,
  ADD COLUMN `live_check_notes` TEXT NULL AFTER `live_check_meeting_url`,
  ADD COLUMN `live_check_verified_by` INT UNSIGNED NULL AFTER `live_check_notes`,
  ADD COLUMN `live_check_completed_at` DATETIME NULL AFTER `live_check_verified_by`;
