CREATE TABLE `partner_links` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`company_id` text NOT NULL,
	`account_id` text NOT NULL,
	`person_id` text NOT NULL,
	`email_hash` text NOT NULL,
	`access` text NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`issued_at` text NOT NULL,
	`last_used_at` text,
	`turned_off_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `partner_links_token_hash_unique` ON `partner_links` (`token_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `partner_links_live_person_unique` ON `partner_links` (`owner_user_id`,`person_id`) WHERE "partner_links"."turned_off_at" IS NULL;--> statement-breakpoint
CREATE INDEX `partner_links_owner_account_idx` ON `partner_links` (`owner_user_id`,`account_id`);--> statement-breakpoint
CREATE INDEX `partner_links_email_hash_idx` ON `partner_links` (`email_hash`);--> statement-breakpoint
CREATE TABLE `partner_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`link_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `partner_sessions_token_hash_unique` ON `partner_sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `partner_sessions_link_id_idx` ON `partner_sessions` (`link_id`);