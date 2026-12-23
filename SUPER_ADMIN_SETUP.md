# ElectroMart Super Admin setup

The Super Admin panel is at `/super-admin/login.html`. It is separate from the existing `/admin` panel and uses a separate Firebase browser session. Every `/api/super-admin/...` request verifies a Firebase ID token and requires the exact custom claim `role: "super_admin"`. An existing `admin: true` claim alone is insufficient.

## Database setup

ElectroMart uses Firestore, so there is no SQL migration. The panel writes to the existing `products` collection with the existing storefront fields (`name`, `description`, `price`, `discountPrice`, `stock`, `category`, `brand`, `images`, `active`) plus optional additive fields (`slug`, `sku`, `variants`, `status`, `is_archived`). Missing `status` values on older products are inferred from `active`; no existing product needs rewriting. New `productSlugs` records reserve unique slugs, and `superAdminAudit` records product changes. Neither collection is readable or writable from browser clients after deploying the updated `firestore.rules`.

Archiving sets `status: "archived"`, `is_archived: true`, and `active: false`. Restoring sets `status: "active"`, `is_archived: false`, and `active: true`. Historical orders are never deleted. There is no hard-delete action.

Product images are stored in the existing Firebase Storage bucket under `products/super-admin/`. The upload endpoint accepts only JPG, PNG, and WebP files up to 3 MB, one image per request. The form supports up to 12 images and their order is the order saved in the product document. Images removed from a product are left in storage for manual review; the panel does not delete files.

## Server configuration

Set `FIREBASE_SERVICE_ACCOUNT_JSON` as a private Production environment variable in the Vercel project. Its value is the complete Firebase service account JSON for `electronics-ecommerce-c05da`. Keep it out of Git and browser code. The optional `FIREBASE_STORAGE_BUCKET` variable can override the existing bucket name if that bucket changes. Redeploy after adding environment variables. Deploy `firestore.rules` using the existing Firebase project configuration.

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
