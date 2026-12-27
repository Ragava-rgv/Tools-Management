CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `subscription_payments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`shop_id` integer,
	`shop_code` text NOT NULL,
	`shop_name` text NOT NULL,
	`kind` text NOT NULL,
	`plan_name` text,
	`periods` integer DEFAULT 1 NOT NULL,
	`amount_paise` integer NOT NULL,
	`method` text NOT NULL,
	`reference` text,
	`paid_on` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sub_pay_date_idx` ON `subscription_payments` (`paid_on`);--> statement-breakpoint
CREATE INDEX `sub_pay_shop_idx` ON `subscription_payments` (`shop_code`);