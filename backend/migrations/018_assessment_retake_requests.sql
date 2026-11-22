-- Migration 018: In-App Assessment Retake Requests
CREATE TABLE IF NOT EXISTS `assessment_retake_requests` (
    `request_id` int unsigned NOT NULL AUTO_INCREMENT,
    `agent_id` int unsigned NOT NULL,
    `topic_id` int unsigned NOT NULL,
    `reason` text COLLATE utf8mb4_unicode_ci NOT NULL,
    `status` enum('PENDING','APPROVED','DENIED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',
    `reviewed_by` int unsigned DEFAULT NULL,
    `review_notes` text COLLATE utf8mb4_unicode_ci,
    `reviewed_at` datetime DEFAULT NULL,
    `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`request_id`),
    KEY `idx_retake_agent_topic_status` (`agent_id`, `topic_id`, `status`),
    KEY `idx_retake_status_created` (`status`, `created_at`),
    CONSTRAINT `fk_retake_agent` FOREIGN KEY (`agent_id`) REFERENCES `agents` (`agent_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_retake_topic` FOREIGN KEY (`topic_id`) REFERENCES `assessment_topics` (`topic_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_retake_reviewer` FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`user_id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
