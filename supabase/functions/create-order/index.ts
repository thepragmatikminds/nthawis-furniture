import { createClient } from "npm:@supabase/supabase-js@2";

const allowedMethods = new Set([
  "manual",
  "cash_on_delivery",
  "airtel_money",
  "tnm_mpamba",
  "card",
]);
const allowedNotificationChannels = new Set(["email", "sms", "whatsapp"]);

const allowedOrigins = new Set(
  (Deno.env.get("ALLOWED_ORIGINS") ??
    "https://thepragmatikminds.github.io,http://localhost:8765,http://127.0.0.1:8765,capacitor://localhost")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
);

function responseHeaders(origin: string | null): Headers {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Vary": "Origin",
  });
  if (origin && allowedOrigins.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, idempotency-key, x-client-info");
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  }
  return headers;
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  headers: Headers,
): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

async function hashValue(value: string, salt: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:${value}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  const headers = responseHeaders(origin);

  if (request.method === "OPTIONS") {
    if (origin && !allowedOrigins.has(origin)) {
      return jsonResponse({ error: "Origin is not allowed." }, 403, headers);
    }
    return new Response(null, { status: 204, headers });
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405, headers);
  }
  if (origin && !allowedOrigins.has(origin)) {
    return jsonResponse({ error: "Origin is not allowed." }, 403, headers);
  }
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonResponse({ error: "Send the order as JSON." }, 415, headers);
  }

  const rawBody = await request.text();
  if (rawBody.length > 16_384) {
    return jsonResponse({ error: "The order request is too large." }, 413, headers);
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "The order request is not valid JSON." }, 400, headers);
  }
  if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
    return jsonResponse({ error: "The order request must be a JSON object." }, 400, headers);
  }
  const body = parsedBody as Record<string, unknown>;

  const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const deliveryAddress = typeof body.deliveryAddress === "string" ? body.deliveryAddress.trim() : "";
  const paymentMethod = typeof body.paymentMethod === "string" ? body.paymentMethod : "";
  const requestKey = typeof body.requestKey === "string" ? body.requestKey : "";
  const privacyConsent = body.privacyConsent === true;
  const items = body.items;
  const notificationChannels = body.notificationChannels === undefined
    ? []
    : body.notificationChannels;

  if (
    customerName.length < 2 || customerName.length > 120 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
    phone.length < 5 || phone.length > 40 ||
    deliveryAddress.length < 8 || deliveryAddress.length > 600 ||
    !allowedMethods.has(paymentMethod) ||
    !privacyConsent ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestKey) ||
    !Array.isArray(items) || items.length < 1 || items.length > 20 ||
    !Array.isArray(notificationChannels) || notificationChannels.length > allowedNotificationChannels.size ||
    new Set(notificationChannels).size !== notificationChannels.length ||
    !notificationChannels.every((channel) => typeof channel === "string" && allowedNotificationChannels.has(channel))
  ) {
    return jsonResponse({ error: "Check the contact details and order items, then try again." }, 400, headers);
  }

  const quantities = new Set<string>();
  const normalizedItems: Array<{ productId: string; quantity: number }> = [];
  for (const item of items) {
    if (
      !item || typeof item !== "object" ||
      typeof item.productId !== "string" ||
      !/^[a-z0-9][a-z0-9-]{0,79}$/.test(item.productId) ||
      !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10 ||
      quantities.has(item.productId)
    ) {
      return jsonResponse({ error: "One or more items in the bag are invalid." }, 400, headers);
    }
    quantities.add(item.productId);
    normalizedItems.push({ productId: item.productId, quantity: item.quantity });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const hashSalt = Deno.env.get("ORDER_HASH_SALT");
  if (!supabaseUrl || !serviceRoleKey || !hashSalt) {
    console.error("Order function configuration is incomplete.");
    return jsonResponse({ error: "Order requests are temporarily unavailable." }, 503, headers);
  }

  const forwardedFor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const [ipHash, emailHash] = await Promise.all([
    hashValue(forwardedFor, hashSalt),
    hashValue(email, hashSalt),
  ]);
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await supabase.rpc("create_order_request_with_notifications", {
    p_request_key: requestKey,
    p_ip_hash: ipHash,
    p_email_hash: emailHash,
    p_customer_name: customerName,
    p_email: email,
    p_phone: phone,
    p_delivery_address: deliveryAddress,
    p_payment_method: paymentMethod,
    p_privacy_consent: privacyConsent,
    p_items: normalizedItems,
    p_notification_channels: notificationChannels,
  });

  if (error) {
    const message = error.message ?? "";
    if (message.includes("RATE_LIMITED")) {
      return jsonResponse({ error: "Too many order requests. Please try again later." }, 429, headers);
    }
    if (message.includes("INSUFFICIENT_STOCK")) {
      return jsonResponse({ error: "One or more items are no longer available in that quantity." }, 409, headers);
    }
    if (message.includes("PRODUCT_UNAVAILABLE")) {
      return jsonResponse({ error: "One or more items are no longer available." }, 409, headers);
    }
    if (message.includes("INVALID_ORDER")) {
      return jsonResponse({ error: "Check the order details and try again." }, 400, headers);
    }
    console.error("Order request could not be saved.", { code: error.code });
    return jsonResponse({ error: "We couldn't save the order request. Please try again." }, 500, headers);
  }

  return jsonResponse({ order: data }, 201, headers);
});
