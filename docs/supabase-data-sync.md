# Supabase business data and offline sync

The desktop and mobile apps keep local data so core work remains available offline. When signed in and online, each app pushes queued changes and pulls the business catalogue and records from Supabase. The desktop toolbar and mobile Settings page both provide **Sync now**; automatic sync also runs after sign-in, on connectivity changes, and when local changes are queued.

## Cloud records

The existing migration `supabase/migrations/202612130001_business_data_and_product_photos.sql` provides the tenant-scoped product tables and the private `product-photos` bucket. It has already been applied; do not rerun it.

The new migration `supabase/migrations/202612150001_business_sync_records.sql` adds the `business_sync_records` table for sales, debtor accounts and payments, creditor accounts and payments, and purchases. Products continue to use the existing `products` table. Row-level security limits each table to the authenticated user's business; agents resolve to their admin's business ID.

Apply `202612150001_business_sync_records.sql` to the Supabase project before using cross-device sync. Until it is applied, business-record sync will report a cloud table error. The migration does not copy existing local data into Supabase. Existing records sync only if they are represented in that device's pending outbox or subsequently changed; there is no bulk historical import.

## Product photos

Product image data is uploaded to the private `product-photos` bucket, not stored in database rows as base64. The app stores the object path in `products.image_path` and requests signed URLs for viewing. Paths use the business UUID and product ID, such as `<business-id>/<product-id>/main.webp`. JPEG, PNG, WebP, and AVIF images up to 5 MiB are supported. Each device retains its local image copy for offline use.

## Offline behavior and limitations

Failed uploads remain in the local outbox and are shown as pending with an error; local records are not deleted after upload. Sync uses stable record IDs and upserts to avoid duplicating a record during retries. Product edits on mobile are checked against the cloud update timestamp. Concurrent edits to other records are not merged; the latest cloud write can replace an earlier version.

Desktop browser mode uses browser storage, the Tauri desktop app uses local SQLite, and the mobile app uses local SQLite. All clients must be signed into the same Supabase business account to share cloud data. Local-only data that has no pending outbox entry is not uploaded automatically.
