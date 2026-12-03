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

Set the order-request hashing secret and allowed browser origins, then deploy the Edge Function:

```text
supabase secrets set ORDER_HASH_SALT=YOUR_LONG_RANDOM_SECRET ALLOWED_ORIGINS=https://thepragmatikminds.github.io,http://localhost:8765,http://127.0.0.1:8765,capacitor://localhost
supabase functions deploy create-order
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

## Checkout and customer data

Checkout currently submits an **order request only**. Cash on delivery, Airtel Money, TNM Mpamba, card, and “please advise me” are recorded as preferences for the store to confirm. No payment is charged or automated. Gateway integrations require separate provider accounts and credentials and are not implemented.

The demo mode disables order submission. Before switching it off, replace sample products with real prices and stock, publish the store's contact, delivery, returns, and privacy information, and confirm the customer-data retention process. Order requests contain names, phone numbers, email addresses, and delivery addresses; keep production database access restricted.

The customer-facing delivery, returns, and privacy terms are published in [`policies.html`](./policies.html). Review them against applicable local requirements and confirm the store's operational practices before enabling live order requests.

## Shared catalogue for other clients

The storefront reads [`data/products.json`](./data/products.json) in demo mode and the Supabase REST API when configured for live use. Future Android, iOS, and Windows clients can use the same Supabase project and public product API. The browser's demo favorites and bag are device-local; persistent customer accounts and cross-device carts are not implemented.
