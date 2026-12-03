import { createClient } from "npm:@supabase/supabase-js@2";

type Channel = "email" | "sms" | "whatsapp";

const validChannels = new Set<string>(["email", "sms", "whatsapp"]);

function isChannel(value: unknown): value is Channel {
  return typeof value === "string" && validChannels.has(value);
}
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
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info");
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

function normalizeMalawiPhone(phone: string): string | null {
  const value = phone.replace(/[^\d+]/g, "");
  if (/^\+265\d{9}$/.test(value)) return value;
  if (/^265\d{9}$/.test(value)) return `+${value}`;
  if (/^0\d{9}$/.test(value)) return `+265${value.slice(1)}`;
  return null;
}

function orderMessage(order: Record<string, unknown>): string {
  return `Hello ${order.customer_name}, your Nthawi's Furniture order #${order.order_number} has been confirmed. For delivery details, contact 0993770092 or nthawisfurniture@gmail.com.`;
}

async function sendEmail(order: Record<string, unknown>): Promise<string | null> {
  const apiKey = Deno.env.get("SENDGRID_API_KEY");
  const fromEmail = Deno.env.get("NOTIFICATION_FROM_EMAIL");
  if (!apiKey || !fromEmail) throw new Error("Email provider is not configured.");

  const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: order.email }] }],
      from: { email: fromEmail, name: "Nthawi's Furniture" },
      subject: `Your order #${order.order_number} is confirmed`,
      content: [{ type: "text/plain", value: orderMessage(order) }],
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Email provider returned HTTP ${response.status}.`);
  return response.headers.get("x-message-id");
}

function normalizeWhatsAppAddress(address: string): string {
  const number = address.replace(/^whatsapp:/i, "");
  return `whatsapp:${number}`;
}

async function sendTwilioMessage(
  order: Record<string, unknown>,
  channel: "sms" | "whatsapp",
): Promise<string | null> {
  const accountSid = Deno.env.get("TWILIO_ACCOUNT_SID");
  const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
  if (!accountSid || !authToken) throw new Error("Messaging provider is not configured.");

  const phone = normalizeMalawiPhone(String(order.phone ?? ""));
  if (!phone) throw new Error("Customer phone number is not a valid Malawi number.");

  const parameters = new URLSearchParams();
  parameters.set("To", channel === "whatsapp" ? `whatsapp:${phone}` : phone);

  if (channel === "sms") {
    const from = Deno.env.get("TWILIO_SMS_FROM");
    if (!from) throw new Error("SMS sender is not configured.");
    parameters.set("From", from);
    parameters.set("Body", orderMessage(order));
  } else {
    const from = Deno.env.get("TWILIO_WHATSAPP_FROM");
    const contentSid = Deno.env.get("TWILIO_WHATSAPP_CONTENT_SID");
    if (!from || !contentSid) throw new Error("WhatsApp sender or approved message template is not configured.");
    parameters.set("From", normalizeWhatsAppAddress(from));
    parameters.set("ContentSid", contentSid);
    parameters.set("ContentVariables", JSON.stringify({
      "1": String(order.customer_name),
      "2": String(order.order_number),
    }));
  }

  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
    {
      method: "POST",
      headers: {
        "Authorization": `Basic ${btoa(`${accountSid}:${authToken}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: parameters,
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) throw new Error(`Messaging provider returned HTTP ${response.status}.`);
  const result = await response.json();
  return typeof result.sid === "string" ? result.sid : null;
}

async function sendNotification(order: Record<string, unknown>, channel: Channel): Promise<string | null> {
  if (channel === "email") return await sendEmail(order);
  return await sendTwilioMessage(order, channel);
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
    return jsonResponse({ error: "Send the notification request as JSON." }, 415, headers);
  }

  const authorization = request.headers.get("authorization") ?? "";
  const accessToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!accessToken) return jsonResponse({ error: "Sign in as a store admin." }, 401, headers);
  if (!supabaseUrl || !serviceRoleKey) {
    console.error("Notification function configuration is incomplete.");
    return jsonResponse({ error: "Notifications are temporarily unavailable." }, 503, headers);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await supabase.auth.getUser(accessToken);
  if (userError || !userData.user) {
    return jsonResponse({ error: "Sign in again before sending notifications." }, 401, headers);
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (profileError) {
    console.error("Notification admin check failed.", { code: profileError.code });
    return jsonResponse({ error: "Could not verify store-admin access." }, 500, headers);
  }
  if (profile?.role !== "admin") {
    return jsonResponse({ error: "This account does not have store-admin access." }, 403, headers);
  }

  const rawBody = await request.text();
  if (rawBody.length > 4_096) {
    return jsonResponse({ error: "The notification request is too large." }, 413, headers);
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "The notification request is not valid JSON." }, 400, headers);
  }
  if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
    return jsonResponse({ error: "The notification request must be a JSON object." }, 400, headers);
  }
  const body = parsedBody as Record<string, unknown>;
  const orderId = typeof body.orderId === "string" ? body.orderId : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)) {
    return jsonResponse({ error: "A valid order ID is required." }, 400, headers);
  }

  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select("id,order_number,status,customer_name,email,phone,notification_channels")
    .eq("id", orderId)
    .maybeSingle();
  if (orderError) {
    console.error("Confirmed order could not be loaded for notifications.", { code: orderError.code });
    return jsonResponse({ error: "Could not load this order." }, 500, headers);
  }
  if (!order) return jsonResponse({ error: "Order not found." }, 404, headers);
  if (!["confirmed", "processing", "completed"].includes(order.status)) {
    return jsonResponse({ error: "Notifications can only be sent after an order is confirmed." }, 409, headers);
  }

  const channels = Array.isArray(order.notification_channels)
    ? order.notification_channels.filter(isChannel)
    : [];
  if (!channels.length) {
    return jsonResponse({ orderId, results: [], sent: 0, failed: 0, message: "No notification channels were selected." }, 200, headers);
  }

  const { error: queueError } = await supabase
    .from("order_notification_deliveries")
    .upsert(
      channels.map((channel: Channel) => ({ order_id: orderId, channel, status: "pending" })),
      { onConflict: "order_id,channel", ignoreDuplicates: true },
    );
  if (queueError) {
    console.error("Notification delivery records could not be created.", { code: queueError.code });
    return jsonResponse({ error: "Could not prepare confirmation notifications." }, 500, headers);
  }

  const { data: deliveries, error: deliveriesError } = await supabase
    .from("order_notification_deliveries")
    .select("id,channel,status")
    .eq("order_id", orderId)
    .in("channel", channels);
  if (deliveriesError) {
    console.error("Notification delivery records could not be loaded.", { code: deliveriesError.code });
    return jsonResponse({ error: "Could not load confirmation notifications." }, 500, headers);
  }

  const results: Array<{ channel: Channel; status: string; error?: string }> = [];
  for (const delivery of deliveries ?? []) {
    const channel = delivery.channel as Channel;
    if (delivery.status === "sent") {
      results.push({ channel, status: "already_sent" });
      continue;
    }

    const { data: claimed, error: claimError } = await supabase.rpc(
      "claim_order_notification_delivery",
      { p_delivery_id: delivery.id },
    );
    if (claimError) {
      console.error("Notification delivery could not be claimed.", { code: claimError.code });
      results.push({ channel, status: "failed", error: "Could not start this notification." });
      continue;
    }
    if (!claimed) {
      results.push({ channel, status: "sending" });
      continue;
    }

    try {
      const providerMessageId = await sendNotification(order, channel);
      const { error: updateError } = await supabase
        .from("order_notification_deliveries")
        .update({
          status: "sent",
          provider_message_id: providerMessageId,
          last_error: null,
          sent_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", delivery.id);
      if (updateError) throw new Error("Could not save notification delivery status.");
      results.push({ channel, status: "sent" });
    } catch (error) {
      const safeMessage = error instanceof Error ? error.message.slice(0, 500) : "Notification delivery failed.";
      const { error: updateError } = await supabase
        .from("order_notification_deliveries")
        .update({
          status: "failed",
          last_error: safeMessage,
          updated_at: new Date().toISOString(),
        })
        .eq("id", delivery.id);
      if (updateError) console.error("Notification failure status could not be saved.", { code: updateError.code });
      results.push({ channel, status: "failed", error: safeMessage });
    }
  }

  return jsonResponse({
    orderId,
    results,
    sent: results.filter((result) => result.status === "sent").length,
    failed: results.filter((result) => result.status === "failed").length,
  }, 200, headers);
});
