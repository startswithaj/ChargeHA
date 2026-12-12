ALTER TABLE `energy_readings` ADD `interval_seconds` integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE `vehicle_charge_readings` ADD `interval_seconds` integer DEFAULT 60 NOT NULL;