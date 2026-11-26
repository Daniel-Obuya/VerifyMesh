-- Migration 024: Add assignment performance_rating and past-task lookup index

ALTER TABLE `task_assignments`
  ADD COLUMN `performance_rating` decimal(2,1) DEFAULT NULL AFTER `completion_notes`,
  ADD KEY `idx_ta_agent_completed` (`agent_id`, `assignment_status`, `completed_at`);
