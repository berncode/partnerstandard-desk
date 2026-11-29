CREATE TABLE `crm_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`company_id` text NOT NULL,
	`kind` text NOT NULL,
	`base_url` text NOT NULL,
	`key_enc` text NOT NULL,
	`key_last4` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`matched_at` text,
	`cursor_at` text,
	`cursor_id` text,
	`last_read_at` text,
	`last_full_at` text,
	`last_tried_at` text,
	`walked_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `crm_connections_company_id_unique` ON `crm_connections` (`company_id`);--> statement-breakpoint
CREATE INDEX `crm_connections_user_id_idx` ON `crm_connections` (`user_id`);