CREATE TABLE `activity` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`shop_id` integer,
	`user_id` integer,
	`action` text NOT NULL,
	`record` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `activity_shop_idx` ON `activity` (`shop_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `plans` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`price_paise` integer NOT NULL,
	`months` integer NOT NULL,
	`user_limit` integer DEFAULT 3 NOT NULL,
	`device_limit` integer DEFAULT 2 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rate_limits` (
	`key` text PRIMARY KEY NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	`window_start` integer NOT NULL,
	`locked_until` integer
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`access_hash` text NOT NULL,
	`access_expires_at` integer NOT NULL,
	`refresh_hash` text NOT NULL,
	`prev_refresh_hash` text,
	`expires_at` integer NOT NULL,
	`device` text NOT NULL,
	`created_at` text NOT NULL,
	`revoked_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_access_uq` ON `sessions` (`access_hash`);--> statement-breakpoint
CREATE INDEX `sessions_refresh_idx` ON `sessions` (`refresh_hash`);--> statement-breakpoint
CREATE INDEX `sessions_prev_refresh_idx` ON `sessions` (`prev_refresh_hash`);--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `setup_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `setup_links_hash_uq` ON `setup_links` (`token_hash`);--> statement-breakpoint
CREATE TABLE `shops` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`shop_code` text NOT NULL,
	`name` text NOT NULL,
	`phone` text,
	`city` text,
	`gst_number` text,
	`plan_id` integer,
	`user_limit` integer DEFAULT 3 NOT NULL,
	`access_until` text NOT NULL,
	`is_trial` integer DEFAULT true NOT NULL,
	`blocked_at` text,
	`block_reason` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shops_code_uq` ON `shops` (`shop_code`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`shop_id` integer,
	`role` text NOT NULL,
	`name` text NOT NULL,
	`mobile` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`password_hash` text,
	`totp_secret_enc` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_mobile_uq` ON `users` (`mobile`);--> statement-breakpoint
CREATE INDEX `users_shop_idx` ON `users` (`shop_id`);