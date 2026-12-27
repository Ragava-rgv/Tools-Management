CREATE TABLE `customers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`shop_id` integer NOT NULL,
	`name` text NOT NULL,
	`name_lower` text NOT NULL,
	`mobile` text NOT NULL,
	`alt_mobile` text,
	`id_type` text NOT NULL,
	`id_number` text NOT NULL,
	`front_key` text,
	`back_key` text,
	`address` text NOT NULL,
	`work_site` text,
	`reference_person` text,
	`note` text,
	`agreed_at` text NOT NULL,
	`colour_override` text,
	`override_reason` text,
	`created_by` integer NOT NULL,
	`created_at` text NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customers_mobile_uq` ON `customers` (`shop_id`,`mobile`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `customers_id_uq` ON `customers` (`shop_id`,`id_number`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `customers_name_idx` ON `customers` (`shop_id`,`name_lower`);--> statement-breakpoint
CREATE TABLE `tools` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`shop_id` integer NOT NULL,
	`name` text NOT NULL,
	`brand` text,
	`category` text DEFAULT 'Other' NOT NULL,
	`description` text,
	`art` text DEFAULT 'Toolbox' NOT NULL,
	`rate_paise` integer NOT NULL,
	`usual_deposit_paise` integer DEFAULT 0 NOT NULL,
	`repair_cost_paise` integer DEFAULT 0 NOT NULL,
	`low_stock` integer DEFAULT 1 NOT NULL,
	`photo_key` text,
	`deleted_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `tools_shop_idx` ON `tools` (`shop_id`,`deleted_at`);--> statement-breakpoint
CREATE TABLE `units` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`shop_id` integer NOT NULL,
	`tool_id` integer NOT NULL,
	`code` text NOT NULL,
	`state` text DEFAULT 'available' NOT NULL,
	`purchase_price_paise` integer,
	`deleted_at` text,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tool_id`) REFERENCES `tools`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `units_code_uq` ON `units` (`shop_id`,`code`) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX `units_tool_idx` ON `units` (`tool_id`);