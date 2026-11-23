CREATE DATABASE IF NOT EXISTS `user_db`;
CREATE DATABASE IF NOT EXISTS `incident_tracker`;

USE `user_db`;

CREATE TABLE IF NOT EXISTS `users` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(255) NOT NULL,
  `email` VARCHAR(255) NOT NULL UNIQUE,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

USE `incident_tracker`;

CREATE TABLE IF NOT EXISTS `incidents` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `log_id` VARCHAR(128) NOT NULL UNIQUE,
  `correlation_id` VARCHAR(128) DEFAULT 'N/A',
  `service_name` VARCHAR(100) DEFAULT 'user-management-api',
  `message` TEXT,
  `error_message` TEXT,
  `stack_trace` LONGTEXT,
  `http_method` VARCHAR(10) DEFAULT NULL,
  `url_path` VARCHAR(255) DEFAULT NULL,
  `status_code` INT DEFAULT NULL,
  `date_time` DATETIME DEFAULT NULL,
  `status` VARCHAR(20) DEFAULT 'OPEN',
  `ai_review` LONGTEXT DEFAULT NULL,
  `raw_log` LONGTEXT,
  `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_correlation_id` (`correlation_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `incident_pull_requests` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `incident_id` INT NOT NULL,
  `pr_number` INT NOT NULL,
  `pr_url` VARCHAR(500) NOT NULL,
  `pr_title` VARCHAR(255) NOT NULL,
  `branch_name` VARCHAR(255) NOT NULL,
  `target_branch` VARCHAR(100) DEFAULT 'main',
  `file_path` VARCHAR(500) DEFAULT NULL,
  `status` VARCHAR(50) DEFAULT 'OPEN',
  `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_incident_id` (`incident_id`),
  CONSTRAINT `fk_incident_pr` FOREIGN KEY (`incident_id`) REFERENCES `incidents` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `incident_emails` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `incident_id` INT NOT NULL,
  `recipient` VARCHAR(255) NOT NULL,
  `subject` VARCHAR(255) NOT NULL,
  `status` VARCHAR(50) DEFAULT 'SENT',
  `message_id` VARCHAR(255) DEFAULT NULL,
  `error_message` TEXT DEFAULT NULL,
  `sent_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_incident_id` (`incident_id`),
  CONSTRAINT `fk_incident_email` FOREIGN KEY (`incident_id`) REFERENCES `incidents` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
