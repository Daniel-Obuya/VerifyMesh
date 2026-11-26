-- Migration 019: Add SHA-256 cryptographic fingerprint column for duplicate certificate document detection

ALTER TABLE `agent_certifications`
    ADD COLUMN `document_sha256` char(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `document_size_bytes`,
    ADD INDEX `idx_agent_certifications_doc_sha256` (`document_sha256`);
