# Nthawi's Furniture

A responsive, installable storefront preview with a shared Supabase backend for the website and future Android, iOS, and Windows clients. The preview catalogue is sample data; do not treat its prices, stock, ratings, or reviews as real store information.

## Run the storefront locally

Serve this folder over HTTP. For example, use the Visual Studio Code Live Server extension and open its local URL. `file://` does not support the fetches and service worker used by the app.

The public preview is published at <https://thepragmatikminds.github.io/nthawis-furniture/>.

## Supabase setup

Create a Supabase project, then link this folder to it with the Supabase CLI:

```text
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

Set the order-request hashing secret and allowed browser origins, apply the database migrations, then deploy the order Edge Functions:

```text
supabase secrets set ORDER_HASH_SALT=YOUR_LONG_RANDOM_SECRET ALLOWED_ORIGINS=https://thepragmatikminds.github.io,http://localhost:8765,http://127.0.0.1:8765,capacitor://localhost
supabase db push
supabase functions deploy create-order
supabase functions deploy notify-order-confirmed
```

Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to the Edge Function. **Never put the service-role key in browser code or commit it.**

Add the Supabase project URL and its public publishable/anon key to [`backend-config.js`](./backend-config.js). The public key is intended for clients; database row-level security protects the data. With `demoMode: true`, the storefront uses sample products and disables order submission. With `demoMode: false`, it reads the live database and permits order requests. Add and verify real products and stock in `/admin.html` before accepting customer orders; an empty live catalogue displays no products.

The public catalogue is read from the `products` table. Product prices and stock are read again and verified on the server when an order is requested; the browser's cart subtotal is not trusted for order totals. The `create-order` Edge Function calls a database transaction that reserves stock, snapshots item prices, limits repeated requests, and creates a manual order request. Cancelling an order restores its stock.

## Create the first store admin

In the Supabase dashboard, invite the store owner's email under **Authentication → Users**. Then, in the SQL Editor, promote that verified account:

```sql
update public.profiles
set role = 'admin'
where id = (
  select id from auth.users where email = lower('store-owner@example.com')
);
```

Replace the example email. Admins sign in at `/admin.html` to maintain the catalogue and update order statuses. Product/order access is protected by Supabase Auth and row-level security.

Admins can filter the catalogue by visible or hidden items, edit visibility, and delete products with no order history. Products referenced by past orders are protected from deletion; hide them instead to remove them from the storefront without changing order records.

Admins can permanently delete cancelled orders from their order cards. Deleting a cancelled order also deletes its order items and notification records; other order statuses cannot be deleted.

## Order-confirmation notifications

Checkout customers can optionally opt into email, SMS, WhatsApp, or any combination. The admin dashboard sends only the selected channels when an order is changed to **Confirmed**. Provider acceptance and failures are recorded; admins can retry failed or not-yet-sent channels. A channel marked accepted is not intentionally sent again. Provider acceptance does not guarantee delivery to the customer's inbox or phone.

The notification function uses SendGrid for email and Twilio for SMS and WhatsApp. Before enabling live notifications:

1. Create a SendGrid account and verify the sender address. A domain you own with SendGrid domain authentication is recommended; personal Gmail senders may have reduced deliverability.
2. Create a Twilio account and verify that it can deliver SMS to Malawi. Add a WhatsApp Business sender and get an order-confirmation template approved. WhatsApp messages require the customer's explicit opt-in and an approved template.
3. Store these values in Supabase **Project Settings → Edge Functions → Secrets**, never in browser code or Git:
   - `SENDGRID_API_KEY` and `NOTIFICATION_FROM_EMAIL` (verified SendGrid sender)
   - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_SMS_FROM`
   - `TWILIO_WHATSAPP_FROM` and `TWILIO_WHATSAPP_CONTENT_SID` (approved template Content SID)
4. Apply migrations and deploy both functions using the commands above. Test with your own opted-in contact details before relying on live delivery.

The WhatsApp template uses two variables: customer name (`{{1}}`) and order number (`{{2}}`). Suggested approved template text: “Hello {{1}}, your Nthawi's Furniture order #{{2}} has been confirmed. For delivery details, contact 0993770092 or nthawisfurniture@gmail.com.”

Email, SMS, and WhatsApp are external services and delivery is not guaranteed. If a provider is not configured or a send fails, the admin dashboard displays the failure and offers a retry; the store should still follow up directly. Never ask customers to share verification codes in a notification.

## Checkout and customer data

Checkout currently submits an **order request only**. Cash on delivery, Airtel Money, TNM Mpamba, card, and “please advise me” are recorded as preferences for the store to confirm. No payment is charged or automated. Gateway integrations require separate provider accounts and credentials and are not implemented.

The demo mode disables order submission. Before switching it off, replace sample products with real prices and stock, publish the store's contact, delivery, returns, and privacy information, and confirm the customer-data retention process. Order requests contain names, phone numbers, email addresses, and delivery addresses; keep production database access restricted.

The customer-facing delivery, returns, and privacy terms are published in [`policies.html`](./policies.html). Review them against applicable local requirements and confirm the store's operational practices before enabling live order requests.

## Shared catalogue for other clients

The storefront reads [`data/products.json`](./data/products.json) in demo mode and the Supabase REST API when configured for live use. Future Android, iOS, and Windows clients can use the same Supabase project and public product API. The browser's demo favorites and bag are device-local; persistent customer accounts and cross-device carts are not implemented.
