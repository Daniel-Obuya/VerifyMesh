-- Migration 016: Correct task lifecycle statuses (DRAFT, ACTIVE, IN_PROGRESS, CANCELLED) and assignment metadata
ALTER TABLE `tasks`
  MODIFY COLUMN `status` enum('DRAFT','ACTIVE','INACTIVE','IN_PROGRESS','COMPLETED','CANCELLED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT';

UPDATE `tasks` SET `status` = 'DRAFT' WHERE `status` = 'INACTIVE';
UPDATE `tasks` SET `status` = 'IN_PROGRESS' WHERE `status` = 'COMPLETED';

ALTER TABLE `tasks`
  MODIFY COLUMN `status` enum('DRAFT','ACTIVE','IN_PROGRESS','CANCELLED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT';

ALTER TABLE `task_applications`
  ADD COLUMN `assigned_at` datetime DEFAULT NULL AFTER `updated_at`,
  ADD COLUMN `assigned_by` int unsigned DEFAULT NULL AFTER `assigned_at`;
