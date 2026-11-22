-- Migration 015: Add auth_provider column and allow NULL password_hash for Google-only accounts
ALTER TABLE `users`
  MODIFY COLUMN `password_hash` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  ADD COLUMN `auth_provider` enum('LOCAL','GOOGLE','BOTH') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'LOCAL' AFTER `password_hash`;
