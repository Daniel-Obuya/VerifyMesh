-- Migration 017: Certificate Document Uploads & Skills/Categories Integration
-- Safe, additive schema updates preserving all existing records and credential_url values.

ALTER TABLE `agent_certifications`
    ADD COLUMN `document_original_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `credential_url`,
    ADD COLUMN `document_storage_key` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `document_original_name`,
    ADD COLUMN `document_mime_type` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `document_storage_key`,
    ADD COLUMN `document_size_bytes` int unsigned DEFAULT NULL AFTER `document_mime_type`,
    ADD COLUMN `document_uploaded_at` datetime DEFAULT NULL AFTER `document_size_bytes`,
    ADD COLUMN `document_uploaded_by` int unsigned DEFAULT NULL AFTER `document_uploaded_at`,
    ADD INDEX `idx_agent_certifications_doc_key` (`document_storage_key`),
    ADD CONSTRAINT `fk_agent_certifications_doc_uploader`
        FOREIGN KEY (`document_uploaded_by`) REFERENCES `users` (`user_id`)
        ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `skills`
    ADD COLUMN `is_active` tinyint(1) NOT NULL DEFAULT 1 AFTER `description`,
    ADD COLUMN `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER `is_active`,
    ADD COLUMN `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER `created_at`;

ALTER TABLE `agent_skills`
    MODIFY COLUMN `skill_score` decimal(5,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN `proficiency_level` enum('BEGINNER','INTERMEDIATE','ADVANCED','EXPERT') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'INTERMEDIATE' AFTER `skill_score`,
    ADD COLUMN `evidence_status` enum('SELF_DECLARED','EVIDENCE_SUPPORTED','ASSESSMENT_VERIFIED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'SELF_DECLARED' AFTER `proficiency_level`,
    ADD COLUMN `notes` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `evidence_status`,
    ADD COLUMN `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER `notes`,
    ADD COLUMN `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER `created_at`;

CREATE TABLE IF NOT EXISTS `task_skills` (
    `task_id` int unsigned NOT NULL,
    `skill_id` int unsigned NOT NULL,
    `is_mandatory` tinyint(1) NOT NULL DEFAULT 0,
    `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`task_id`, `skill_id`),
    KEY `idx_task_skills_skill` (`skill_id`),
    CONSTRAINT `fk_task_skills_task` FOREIGN KEY (`task_id`) REFERENCES `tasks` (`task_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_task_skills_skill` FOREIGN KEY (`skill_id`) REFERENCES `skills` (`skill_id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
