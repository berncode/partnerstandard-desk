CREATE TABLE `deal_books` (
	`company_id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`file_id` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deal_books_file_id_unique` ON `deal_books` (`file_id`);