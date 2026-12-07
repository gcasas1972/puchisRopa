CREATE TABLE "product_pattern_images" (
	"id" text PRIMARY KEY NOT NULL,
	"pattern_id" text NOT NULL,
	"image_url" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "product_pattern_images_pattern_position_unique" UNIQUE("pattern_id","position")
);
--> statement-breakpoint
CREATE TABLE "product_patterns" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "product_patterns_product_name_unique" UNIQUE("product_id","name"),
	CONSTRAINT "product_patterns_product_position_unique" UNIQUE("product_id","position")
);
--> statement-breakpoint
INSERT INTO "product_patterns" ("id", "product_id", "name", "position", "is_active")
SELECT gen_random_uuid()::text, "id", 'Estampado 1', 0, true FROM "products";
--> statement-breakpoint
INSERT INTO "product_pattern_images" ("id", "pattern_id", "image_url", "position")
SELECT gen_random_uuid()::text, patterns."id", images."image_url", images."position"
FROM "product_images" AS images
INNER JOIN "product_patterns" AS patterns ON patterns."product_id" = images."product_id";
--> statement-breakpoint
ALTER TABLE "product_variants" DROP CONSTRAINT "product_variants_product_size_unique";--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "pattern_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "pattern_id" text;--> statement-breakpoint
UPDATE "product_variants" AS variants
SET "pattern_id" = patterns."id"
FROM "product_patterns" AS patterns
WHERE patterns."product_id" = variants."product_id";
--> statement-breakpoint
UPDATE "order_items" AS items
SET "pattern_name" = patterns."name"
FROM "product_variants" AS variants
INNER JOIN "product_patterns" AS patterns ON patterns."id" = variants."pattern_id"
WHERE variants."id" = items."variant_id";
--> statement-breakpoint
ALTER TABLE "product_variants" ALTER COLUMN "pattern_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ALTER COLUMN "pattern_name" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "product_pattern_images" ADD CONSTRAINT "product_pattern_images_pattern_id_product_patterns_id_fk" FOREIGN KEY ("pattern_id") REFERENCES "public"."product_patterns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_patterns" ADD CONSTRAINT "product_patterns_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_pattern_id_product_patterns_id_fk" FOREIGN KEY ("pattern_id") REFERENCES "public"."product_patterns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_pattern_size_unique" UNIQUE("pattern_id","size");