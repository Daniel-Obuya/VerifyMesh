-- Migration 023: Add persistent in-app notifications table for Stage 5
-- Supports formal task assignments, application lifecycle updates, and assignment completion/cancellation.

CREATE TABLE IF NOT EXISTS `notifications` (
  `notification_id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `user_id` int unsigned NOT NULL,
  `notification_type` enum(
    'TASK_ASSIGNED',
    'APPLICATION_UNDER_REVIEW',
    'APPLICATION_SHORTLISTED',
    'APPLICATION_REJECTED',
    'ASSIGNMENT_COMPLETED',
    'ASSIGNMENT_CANCELLED',
    'SYSTEM'
  ) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'SYSTEM',
  `title` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,
  `message` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `action_url` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `related_task_id` int unsigned DEFAULT NULL,
  `related_application_id` bigint unsigned DEFAULT NULL,
  `related_assignment_id` bigint unsigned DEFAULT NULL,
  `is_read` tinyint(1) NOT NULL DEFAULT '0',
  `read_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`notification_id`),
  KEY `idx_notifications_user_read_created` (`user_id`, `is_read`, `created_at`),
  KEY `idx_notifications_assignment` (`related_assignment_id`),
  CONSTRAINT `fk_notifications_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_notifications_task` FOREIGN KEY (`related_task_id`) REFERENCES `tasks` (`task_id`) ON DELETE SET NULL,
  CONSTRAINT `fk_notifications_application` FOREIGN KEY (`related_application_id`) REFERENCES `task_applications` (`application_id`) ON DELETE SET NULL,
  CONSTRAINT `fk_notifications_assignment` FOREIGN KEY (`related_assignment_id`) REFERENCES `task_assignments` (`assignment_id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
