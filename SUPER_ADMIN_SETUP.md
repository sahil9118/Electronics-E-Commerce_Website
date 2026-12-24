# ElectroMart Super Admin setup

The Super Admin panel is at `/super-admin/login.html`. It is separate from the existing `/admin` panel and uses a separate Firebase browser session. Every `/api/super-admin/...` request verifies a Firebase ID token and requires the exact custom claim `role: "super_admin"`. An existing `admin: true` claim alone is insufficient.

## Database setup

ElectroMart uses Firestore, so there is no SQL migration. The panel writes to the existing `products` collection with the existing storefront fields (`name`, `description`, `price`, `discountPrice`, `stock`, `category`, `brand`, `images`, `active`) plus additive fields (`slug`, `sku`, `variants`, `status`, `is_archived`, `frontImageUrl`, `galleryImageUrls`). The Front Image is also `images[0]` for existing storefront code. Missing `status` and image fields on older products are inferred from `active` and `images`/`image`; no existing product needs rewriting. New `productSlugs` records reserve unique slugs, and `superAdminAudit` records product changes. Neither collection is readable or writable from browser clients after deploying the updated `firestore.rules`.

Archiving sets `status: "archived"`, `is_archived: true`, and `active: false`. Restoring sets `status: "active"`, `is_archived: false`, and `active: true`. Historical orders are never deleted. There is no hard-delete action.

Both Admin and Super Admin product forms upload through the Firebase browser SDK to unique paths under `products/{productId}/front/` and `products/{productId}/gallery/`. The Front Image is required when saving; up to 11 additional images can be reordered. JPG, PNG, and WebP files up to 5 MB are accepted by the forms and enforced by `storage.rules`. Replacing or removing an image changes only the product's image URLs; existing Storage files are not deleted. Legacy images remain readable. The previous `/api/super-admin/upload` endpoint remains for compatibility but the new forms do not call it.

## Server configuration

Set `FIREBASE_SERVICE_ACCOUNT_JSON` as a private Production environment variable in the Vercel project. Its value is the complete Firebase service account JSON for `electronics-ecommerce-c05da`. Keep it out of Git and browser code. The optional `FIREBASE_STORAGE_BUCKET` variable can override the existing bucket name if that bucket changes. Redeploy after adding environment variables. Deploy both `firestore.rules` and `storage.rules` using the existing Firebase project configuration. Product create/update is allowed only to Auth users with `admin: true` or `role: "super_admin"`; product document deletion and Storage object update/deletion are denied. Banners and user uploads retain their existing rules.

The site uses live Firestore listeners, so product and category displays refresh from Firestore; there is no separate storefront cache to invalidate. The product detail page now hides products with `active: false` when loaded directly or archived while open.

## Promote the first account

Use an **existing Firebase Auth user** that you control. The script preserves all existing claims and adds `admin: true` and `role: "super_admin"`; it does not create or change a password. First inspect the account with:

```powershell
node scripts/promoteSuperAdmin.mjs you@example.com
```

Then, after reviewing the account, promote it with:

```powershell
node scripts/promoteSuperAdmin.mjs you@example.com --apply
```

Keep the Firebase service account in the ignored `serviceAccountKey.json` file while running the script. Sign out and back in after promotion so Firebase issues a fresh token. Do not put any administrator email or password into frontend code.

## Regression checklist

- Existing storefront home and products pages still show active products; draft and archived products disappear.
- Existing customer login, registration, cart, and checkout continue to use their original routes and APIs.
- Existing `/admin` pages and `admin: true` authorization still work.
- A normal customer and a legacy admin receive 403 from every Super Admin API; an unsigned request receives 401.
- Create, edit, archive, restore, image order, and audit entries work for a promoted Super Admin.
- A direct link to an archived product does not display or sell it; historical order data remains intact.

This panel does not change payment logic or activate real payment gateways. On the Vercel deployment, the Super Admin API cannot run until its private Firebase credential is configured.
