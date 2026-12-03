const CONFIG = window.NTHAWIS_CONFIG || {};
const API_URL = typeof CONFIG.supabaseUrl === "string" ? CONFIG.supabaseUrl.replace(/\/+$/, "") : "";
const API_KEY = typeof CONFIG.supabaseAnonKey === "string" ? CONFIG.supabaseAnonKey : "";
const SESSION_KEY = "nthawis-admin-session";
const session = readSession();
let catalogueProducts = [];

const ui = {
  login: document.querySelector("#admin-login"),
  dashboard: document.querySelector("#admin-dashboard"),
  loginForm: document.querySelector("#admin-login-form"),
  loginMessage: document.querySelector("#login-message"),
  dashboardMessage: document.querySelector("#dashboard-message"),
  productsBody: document.querySelector("#products-body"),
  catalogueFilter: document.querySelector("#product-visibility-filter"),
  ordersList: document.querySelector("#orders-list"),
  productForm: document.querySelector("#product-form"),
  productTable: document.querySelector("#products-body"),
  toast: document.querySelector("#admin-toast"),
};

function readSession() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
  } catch {
    return null;
  }
}

function setMessage(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("is-error", isError);
  element.hidden = false;
}

function clearMessage(element) {
  element.textContent = "";
  element.hidden = true;
  element.classList.remove("is-error");
}

function showToast(message) {
  const toast = document.createElement("div");
  toast.className = "admin-toast";
  toast.textContent = message;
  ui.toast.append(toast);
  window.setTimeout(() => toast.remove(), 3000);
}

function formatPrice(amount) {
  return `MK ${new Intl.NumberFormat("en-MW", { maximumFractionDigits: 0 }).format(Number(amount))}`;
}

function productIdSlug(value) {
  return value.trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

async function request(path, options = {}, token = session?.access_token) {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      apikey: API_KEY,
      Authorization: `Bearer ${token || API_KEY}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const message = body?.message || body?.msg || body?.error_description || "The server rejected the request.";
    const error = new Error(message);
    error.code = body?.code;
    throw error;
  }
  return body;
}

async function checkAdmin(accessToken, userId) {
  const profiles = await request(
    `/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(userId)}`,
    {},
    accessToken,
  );
  if (!Array.isArray(profiles) || profiles[0]?.role !== "admin") {
    throw new Error("This account does not have store-admin access.");
  }
}

function renderAdminProducts() {
  const filter = ui.catalogueFilter.value;
  const products = catalogueProducts.filter((product) => (
    filter === "all" || (filter === "visible" ? product.is_active : !product.is_active)
  ));
  ui.productsBody.replaceChildren();
  if (!products.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.className = "admin-empty-row";
    cell.textContent = catalogueProducts.length
      ? `No ${filter === "visible" ? "visible" : "hidden"} products.`
      : "No products yet. Add the first piece above.";
    row.append(cell);
    ui.productsBody.append(row);
    return;
  }

  for (const product of products) {
    const row = document.createElement("tr");
    for (const value of [
      `${product.name} · ${product.category}`,
      formatPrice(product.price_mwk),
      product.stock_on_hand,
      product.is_active ? "Visible" : "Hidden",
    ]) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    const actionCell = document.createElement("td");
    const edit = document.createElement("button");
    edit.className = "button-outline";
    edit.type = "button";
    edit.textContent = "Edit";
    edit.dataset.action = "edit-product";
    edit.dataset.id = product.id;
    const actions = document.createElement("div");
    actions.className = "admin-product-actions";
    actions.append(edit);
    const remove = document.createElement("button");
    remove.className = "button-delete";
    remove.type = "button";
    remove.textContent = "Delete";
    remove.dataset.action = "delete-product";
    remove.dataset.id = product.id;
    remove.dataset.name = product.name;
    remove.setAttribute("aria-label", `Delete ${product.name}`);
    actions.append(remove);
    actionCell.replaceChildren(actions);
    row.append(actionCell);
    ui.productsBody.append(row);
  }
}

async function loadProducts() {
  try {
    const products = await request(
      "/rest/v1/products?select=id,name,category,price_mwk,stock_on_hand,is_active&order=created_at.desc",
    );
    catalogueProducts = products;
    renderAdminProducts();
    return true;
  } catch (error) {
    setMessage(ui.dashboardMessage, error instanceof Error ? error.message : "Could not load products.", true);
    return false;
  }
}

function buildOrderCard(order) {
  const card = document.createElement("article");
  card.className = "order-card";
  const header = document.createElement("div");
  header.className = "order-card-header";
  const summary = document.createElement("div");
  const title = document.createElement("h3");
  title.textContent = `Order #${order.order_number}`;
  const details = document.createElement("p");
  details.textContent = `${order.customer_name} · ${order.email} · ${order.phone}`;
  const address = document.createElement("p");
  address.textContent = `Delivery address: ${order.delivery_address}`;
  const total = document.createElement("p");
  total.textContent = `${formatPrice(order.total_mwk)} · ${order.payment_method.replaceAll("_", " ")}`;
  const date = document.createElement("p");
  date.textContent = new Date(order.created_at).toLocaleString();
  summary.append(title, details, address, total, date);
  if (order.status === "cancelled") {
    const remove = document.createElement("button");
    remove.className = "order-delete-button";
    remove.type = "button";
    remove.textContent = "Delete cancelled order";
    remove.dataset.action = "delete-cancelled-order";
    remove.dataset.id = order.id;
    remove.dataset.number = order.order_number;
    remove.setAttribute("aria-label", `Delete cancelled order ${order.order_number}`);
    summary.append(remove);
  }
  const notificationChannels = Array.isArray(order.notification_channels)
    ? order.notification_channels
    : [];
  const deliveries = Array.isArray(order.order_notification_deliveries)
    ? order.order_notification_deliveries
    : [];
  if (notificationChannels.length) {
    const notificationSummary = document.createElement("p");
    notificationSummary.className = "order-notification-summary";
    notificationSummary.textContent = `Customer opted into: ${notificationChannels.join(", ")}.`;
    summary.append(notificationSummary);
    const hasUnsentChannel = notificationChannels.some((channel) => (
      !deliveries.some((delivery) => delivery.channel === channel && delivery.status === "sent")
    ));
    if (["confirmed", "processing", "completed"].includes(order.status) && hasUnsentChannel) {
      const retry = document.createElement("button");
      retry.className = "button-outline";
      retry.type = "button";
      retry.textContent = deliveries.some((delivery) => delivery.status === "failed")
        ? "Retry failed notifications"
        : "Send confirmation notifications";
      retry.dataset.action = "retry-order-notifications";
      retry.dataset.id = order.id;
      summary.append(retry);
    }
    for (const delivery of deliveries) {
      const result = document.createElement("small");
      result.className = `order-notification-result is-${delivery.status}`;
      const deliveryStatus = delivery.status === "sent" ? "accepted by provider" : delivery.status;
      result.textContent = `${delivery.channel}: ${deliveryStatus}${delivery.last_error ? ` — ${delivery.last_error}` : ""}`;
      summary.append(result);
    }
  }

  const status = document.createElement("select");
  status.setAttribute("aria-label", `Status for order ${order.order_number}`);
  status.dataset.action = "change-order-status";
  status.dataset.id = order.id;
  const allowedTransitions = {
    requested: ["requested", "confirmed", "cancelled"],
    confirmed: ["confirmed", "processing", "cancelled"],
    processing: ["processing", "completed", "cancelled"],
    completed: ["completed"],
    cancelled: ["cancelled"],
  };
  for (const value of allowedTransitions[order.status] || [order.status]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value[0].toUpperCase() + value.slice(1);
    option.selected = value === order.status;
    status.append(option);
  }
  header.append(summary, status);
  card.append(header);

  const items = document.createElement("ul");
  items.className = "order-items";
  for (const item of order.order_items || []) {
    const line = document.createElement("li");
    line.textContent = `${item.product_name} × ${item.quantity} — ${formatPrice(item.line_total_mwk)}`;
    items.append(line);
  }
  card.append(items);
  return card;
}

async function loadOrders() {
  const orders = await request(
    "/rest/v1/orders?select=id,order_number,status,payment_method,customer_name,email,phone,delivery_address,total_mwk,created_at,notification_channels,order_items(product_name,quantity,line_total_mwk),order_notification_deliveries(channel,status,attempt_count,last_error)&order=created_at.desc&limit=100",
  );
  ui.ordersList.replaceChildren();
  if (!orders.length) {
    const empty = document.createElement("p");
    empty.className = "orders-empty";
    empty.textContent = "No order requests yet.";
    ui.ordersList.append(empty);
    return;
  }
  for (const order of orders) ui.ordersList.append(buildOrderCard(order));
}

async function loadDashboard() {
  clearMessage(ui.dashboardMessage);
  try {
    await Promise.all([loadProducts(), loadOrders()]);
  } catch (error) {
    setMessage(ui.dashboardMessage, error instanceof Error ? error.message : "Could not load store data.", true);
  }
}

function showDashboard() {
  ui.login.hidden = true;
  ui.dashboard.hidden = false;
  loadDashboard();
}

function resetProductForm() {
  ui.productForm.reset();
  ui.productForm.elements.originalId.value = "";
  ui.productForm.elements.id.disabled = false;
  ui.productForm.elements.active.checked = true;
  ui.productForm.hidden = true;
}

async function signOut() {
  if (session?.access_token && API_URL) {
    try {
      await request("/auth/v1/logout", { method: "POST" });
    } catch (error) {
      console.error("Could not revoke the admin session:", error);
    }
  }
  sessionStorage.removeItem(SESSION_KEY);
  window.location.reload();
}

ui.loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearMessage(ui.loginMessage);
  const submit = ui.loginForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  try {
    if (!API_URL || !API_KEY) throw new Error("Store backend configuration has not been added yet.");
    const formData = new FormData(ui.loginForm);
    const credentials = await request("/auth/v1/token?grant_type=password", {
      method: "POST",
      body: JSON.stringify({ email: formData.get("email"), password: formData.get("password") }),
    }, API_KEY);
    await checkAdmin(credentials.access_token, credentials.user.id);
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({
      access_token: credentials.access_token,
      user_id: credentials.user.id,
    }));
    window.location.reload();
  } catch (error) {
    setMessage(ui.loginMessage, error instanceof Error ? error.message : "Sign-in failed.", true);
  } finally {
    submit.disabled = false;
  }
});

document.querySelector("#new-product").addEventListener("click", () => {
  resetProductForm();
  ui.productForm.hidden = false;
  ui.productForm.elements.id.focus();
});
document.querySelector("#cancel-product").addEventListener("click", resetProductForm);
document.querySelector("#refresh-orders").addEventListener("click", loadDashboard);
document.querySelector("#admin-logout").addEventListener("click", signOut);

ui.productTable.addEventListener("click", async (event) => {
  const deleteButton = event.target.closest('[data-action="delete-product"]');
  if (deleteButton) {
    const productId = deleteButton.dataset.id;
    const productName = deleteButton.dataset.name;
    if (!window.confirm(`Permanently delete "${productName}"? If it has order history, it cannot be deleted; hide it instead.`)) return;
    deleteButton.disabled = true;
    try {
      await request(`/rest/v1/products?id=eq.${encodeURIComponent(productId)}`, {
        method: "DELETE",
        headers: { Prefer: "return=minimal" },
      });
      if (await loadProducts()) showToast("Product deleted.");
    } catch (error) {
      const message = error?.code === "23503"
        ? "This product has order history and cannot be deleted. Hide it instead."
        : error instanceof Error ? error.message : "Could not delete the product.";
      setMessage(ui.dashboardMessage, message, true);
    } finally {
      deleteButton.disabled = false;
    }
    return;
  }

  const button = event.target.closest('[data-action="edit-product"]');
  if (!button) return;
  try {
    const rows = await request(`/rest/v1/products?select=*&id=eq.${encodeURIComponent(button.dataset.id)}`);
    const product = rows[0];
    if (!product) throw new Error("That product could not be found.");
    resetProductForm();
    const form = ui.productForm.elements;
    form.originalId.value = product.id;
    form.id.value = product.id;
    form.id.disabled = true;
    form.name.value = product.name;
    form.category.value = product.category;
    form.priceMwk.value = product.price_mwk;
    form.stock.value = product.stock_on_hand;
    form.badge.value = product.badge || "";
    form.imageUrl.value = product.image_url;
    form.imageAlt.value = product.image_alt;
    form.description.value = product.description;
    form.active.checked = product.is_active;
    ui.productForm.hidden = false;
    ui.productForm.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    setMessage(ui.dashboardMessage, error instanceof Error ? error.message : "Could not load the product.", true);
  }
});
ui.catalogueFilter.addEventListener("change", renderAdminProducts);

ui.productForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = ui.productForm.elements;
  const originalId = form.originalId.value;
  const productId = productIdSlug(form.id.value);
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(productId)) {
    setMessage(ui.dashboardMessage, "Enter a product ID with letters or numbers, for example Chinese Bed.", true);
    form.id.focus();
    return;
  }
  form.id.value = productId;
  const product = {
    id: productId,
    name: form.name.value.trim(),
    category: form.category.value.trim(),
    price_mwk: Number(form.priceMwk.value),
    stock_on_hand: Number(form.stock.value),
    badge: form.badge.value.trim() || null,
    image_url: form.imageUrl.value.trim(),
    image_alt: form.imageAlt.value.trim(),
    description: form.description.value.trim(),
    is_active: form.active.checked,
  };
  const submit = ui.productForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  try {
    await request(
      originalId ? `/rest/v1/products?id=eq.${encodeURIComponent(originalId)}` : "/rest/v1/products",
      {
        method: originalId ? "PATCH" : "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(product),
      },
    );
    resetProductForm();
    await loadProducts();
    showToast("Product saved.");
  } catch (error) {
    setMessage(ui.dashboardMessage, error instanceof Error ? error.message : "Could not save the product.", true);
  } finally {
    submit.disabled = false;
  }
});

ui.ordersList.addEventListener("change", async (event) => {
  const select = event.target.closest('[data-action="change-order-status"]');
  if (!select) return;
  select.disabled = true;
  try {
    const newStatus = select.value;
    const orderId = select.dataset.id;
    try {
      await request(`/rest/v1/orders?id=eq.${encodeURIComponent(orderId)}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ status: newStatus }),
      });
    } catch (error) {
      setMessage(ui.dashboardMessage, error instanceof Error ? error.message : "Could not update the order.", true);
      try {
        await loadOrders();
      } catch (refreshError) {
        console.error("Could not refresh orders after a failed status update:", refreshError);
      }
      return;
    }

    if (newStatus === "confirmed") {
      try {
        const result = await triggerOrderNotifications(orderId);
        const failed = result.results.filter((delivery) => delivery.status === "failed").length;
        const sent = result.results.filter((delivery) => delivery.status === "sent").length;
        if (failed) {
          setMessage(ui.dashboardMessage, `Order confirmed. ${failed} notification${failed === 1 ? "" : "s"} failed; review the delivery status and retry from the order card.`, true);
        } else {
          const message = sent
            ? `Order confirmed; ${sent} notification${sent === 1 ? "" : "s"} accepted by the provider.`
            : result.results.length
              ? "Order confirmed. Notifications were already sent or are being processed."
              : "Order confirmed. No notification channels were selected.";
          showToast(message);
        }
      } catch (error) {
        setMessage(
          ui.dashboardMessage,
          `Order confirmed, but notification processing failed: ${error instanceof Error ? error.message : "unknown error"}`,
          true,
        );
      }
    } else {
      showToast("Order status updated.");
    }

    try {
      await loadOrders();
    } catch (error) {
      setMessage(
        ui.dashboardMessage,
        `Order status was updated, but the order list could not be refreshed: ${error instanceof Error ? error.message : "unknown error"}`,
        true,
      );
    }
  } finally {
    select.disabled = false;
  }
});

async function triggerOrderNotifications(orderId) {
  if (!session?.access_token) throw new Error("Please sign in again before sending notifications.");
  const response = await fetch(`${API_URL}/functions/v1/notify-order-confirmed`, {
    method: "POST",
    headers: {
      apikey: API_KEY,
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ orderId }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(result?.error || "Could not send order confirmation notifications.");
  }
  return result;
}

ui.ordersList.addEventListener("click", async (event) => {
  const remove = event.target.closest('[data-action="delete-cancelled-order"]');
  if (remove) {
    const orderNumber = remove.dataset.number;
    if (!window.confirm(`Permanently delete cancelled order #${orderNumber}? Its order items and notification records will also be deleted. This cannot be undone.`)) return;
    remove.disabled = true;
    try {
      const deleted = await request(
        `/rest/v1/orders?id=eq.${encodeURIComponent(remove.dataset.id)}&status=eq.cancelled`,
        {
          method: "DELETE",
          headers: { Prefer: "return=representation" },
        },
      );
      if (!Array.isArray(deleted) || deleted.length !== 1) {
        throw new Error("That cancelled order was not found or is no longer eligible for deletion. Refresh the orders list and try again.");
      }
      await loadOrders();
      showToast(`Cancelled order #${orderNumber} deleted.`);
    } catch (error) {
      setMessage(ui.dashboardMessage, error instanceof Error ? error.message : "Could not delete the cancelled order.", true);
      try {
        await loadOrders();
      } catch (refreshError) {
        console.error("Could not refresh orders after a delete failure:", refreshError);
      }
    } finally {
      remove.disabled = false;
    }
    return;
  }

  const retry = event.target.closest('[data-action="retry-order-notifications"]');
  if (!retry) return;
  retry.disabled = true;
  try {
    const result = await triggerOrderNotifications(retry.dataset.id);
    const failed = result.results.filter((delivery) => delivery.status === "failed").length;
    const sent = result.results.filter((delivery) => delivery.status === "sent").length;
    if (failed) {
      setMessage(ui.dashboardMessage, `${failed} notification${failed === 1 ? "" : "s"} still failed. Check provider setup and retry again.`, true);
    } else if (sent) {
      showToast(`${sent} notification${sent === 1 ? "" : "s"} accepted by the provider.`);
    } else {
      showToast("Notifications were already sent or are currently being processed.");
    }
    try {
      await loadOrders();
    } catch (error) {
      setMessage(
        ui.dashboardMessage,
        `The notification attempt completed, but the delivery status could not be refreshed: ${error instanceof Error ? error.message : "unknown error"}`,
        true,
      );
    }
  } catch (error) {
    setMessage(ui.dashboardMessage, error instanceof Error ? error.message : "Could not retry notifications.", true);
  } finally {
    retry.disabled = false;
  }
});

if (session?.access_token && session?.user_id && API_URL && API_KEY) {
  checkAdmin(session.access_token, session.user_id)
    .then(showDashboard)
    .catch(() => {
      sessionStorage.removeItem(SESSION_KEY);
      ui.login.hidden = false;
      setMessage(ui.loginMessage, "Please sign in again with an approved admin account.", true);
    });
}
