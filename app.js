const PRODUCT_URL = "./data/products.json";
const CATEGORIES = ["All pieces", "Living room", "Bedroom", "Dining", "Office"];
const CONFIG = window.NTHAWIS_CONFIG || {};
const SUPABASE_URL = typeof CONFIG.supabaseUrl === "string" ? CONFIG.supabaseUrl.replace(/\/+$/, "") : "";
const SUPABASE_ANON_KEY = typeof CONFIG.supabaseAnonKey === "string" ? CONFIG.supabaseAnonKey : "";
const SUPABASE_READY = SUPABASE_URL.startsWith("https://") && SUPABASE_ANON_KEY.length > 0;
const DEMO_MODE = CONFIG.demoMode !== false || !SUPABASE_READY;
const CURRENCY = new Intl.NumberFormat("en-MW", {
  style: "currency",
  currency: "MWK",
  maximumFractionDigits: 0,
});
const STORAGE_KEYS = {
  cart: "nthawis-cart",
  favorites: "nthawis-favorites",
};

const state = {
  products: [],
  category: "All pieces",
  query: "",
  sort: "featured",
  favoritesOnly: false,
  cart: readStorage(STORAGE_KEYS.cart, {}),
  favorites: readStorage(STORAGE_KEYS.favorites, []),
};

const elements = {
  grid: document.querySelector("#product-grid"),
  tabs: document.querySelector("#category-tabs"),
  search: document.querySelector("#product-search"),
  sort: document.querySelector("#sort-products"),
  cart: document.querySelector("#cart-drawer"),
  cartItems: document.querySelector("#cart-items"),
  cartEmpty: document.querySelector("#cart-empty"),
  cartFooter: document.querySelector("#cart-footer"),
  clearCart: document.querySelector(".clear-cart"),
  cartCount: document.querySelector(".cart-count"),
  favoriteCount: document.querySelector(".favorite-count"),
  drawerItemCount: document.querySelector("#drawer-item-count"),
  subtotal: document.querySelector("#cart-subtotal"),
  overlay: document.querySelector("#overlay"),
  quickView: document.querySelector("#quick-view"),
  checkoutDialog: document.querySelector("#checkout-dialog"),
  checkoutForm: document.querySelector("#checkout-form"),
  checkoutError: document.querySelector("#checkout-error"),
  checkoutSubmit: document.querySelector("#checkout-submit"),
  demoBanner: document.querySelector("#demo-banner"),
  toastRegion: document.querySelector("#toast-region"),
};

function readStorage(key, fallback) {
  try {
    const stored = localStorage.getItem(key);
    return stored ? JSON.parse(stored) : fallback;
  } catch {
    return fallback;
  }
}

function formatPrice(amount) {
  return CURRENCY.format(amount).replace("MWK", "MK");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function imageUrl(product, width = 720) {
  const separator = product.image.includes("?") ? "&" : "?";
  return `${product.image}${separator}auto=format&fit=crop&w=${width}&q=82`;
}

function productRating(product) {
  if (!Number.isFinite(product.rating) || product.reviewCount < 1) {
    return `<div class="product-rating">A new favourite</div>`;
  }
  return `<div class="product-rating"><span class="star" aria-label="Rated ${product.rating} out of 5">★</span><span>${product.rating.toFixed(1)}</span><span>(${product.reviewCount} reviews)</span></div>`;
}

function renderTabs() {
  elements.tabs.innerHTML = CATEGORIES.map((category) => `
    <button class="category-tab" type="button" role="tab"
      aria-selected="${state.category === category}"
      data-action="select-category" data-category="${escapeHtml(category)}">${escapeHtml(category)}</button>
  `).join("");
}

function visibleProducts() {
  const search = state.query.trim().toLowerCase();
  const products = state.products.filter((product) => {
    const matchesCategory = state.category === "All pieces" || product.category === state.category;
    const matchesSearch = !search || `${product.name} ${product.category} ${product.description}`.toLowerCase().includes(search);
    const matchesFavorites = !state.favoritesOnly || state.favorites.includes(product.id);
    return matchesCategory && matchesSearch && matchesFavorites;
  });

  if (state.sort === "price-low") products.sort((a, b) => a.price - b.price);
  if (state.sort === "price-high") products.sort((a, b) => b.price - a.price);
  if (state.sort === "rating") products.sort((a, b) => b.rating - a.rating);
  return products;
}

function renderProducts() {
  const products = visibleProducts();
  const heading = state.favoritesOnly ? "No saved pieces yet. Tap the heart on anything you love." : "Nothing here just yet. Try another search.";
  if (!products.length) {
    elements.grid.innerHTML = `<p class="empty-results">${state.products.length ? heading : "Our collection is being prepared. Please check back soon."}</p>`;
    return;
  }

  elements.grid.innerHTML = products.map((product) => `
    <article class="product-card" data-product-id="${escapeHtml(product.id)}">
      <div class="product-image-wrap" data-action="quick-view" data-id="${escapeHtml(product.id)}" tabindex="0" role="button" aria-label="View ${escapeHtml(product.name)}">
        <img src="${escapeHtml(imageUrl(product))}" alt="${escapeHtml(product.imageAlt)}" loading="lazy" />
        ${Number.isInteger(product.stockOnHand) && product.stockOnHand === 0 ? `<span class="product-badge">Out of stock</span>` : product.badge ? `<span class="product-badge">${escapeHtml(product.badge)}</span>` : ""}
        <button class="favorite-button" type="button" aria-label="${state.favorites.includes(product.id) ? "Remove from" : "Add to"} favourites"
          aria-pressed="${state.favorites.includes(product.id)}" data-action="toggle-favorite" data-id="${escapeHtml(product.id)}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.2 8.7c0 5-8.2 10.1-8.2 10.1S3.8 13.7 3.8 8.7a4.2 4.2 0 0 1 7.7-2.3 4.2 4.2 0 0 1 8.7 2.3Z"></path></svg>
        </button>
        <button class="quick-add" type="button" data-action="add-to-cart" data-id="${escapeHtml(product.id)}" ${Number.isInteger(product.stockOnHand) && product.stockOnHand === 0 ? "disabled" : ""}>${Number.isInteger(product.stockOnHand) && product.stockOnHand === 0 ? "Unavailable" : "Add to bag"} <span aria-hidden="true">+</span></button>
      </div>
      <div class="product-info">
        <p class="product-category">${escapeHtml(product.category)}</p>
        <h3 class="product-name" data-action="quick-view" data-id="${escapeHtml(product.id)}" tabindex="0">${escapeHtml(product.name)}</h3>
        <p class="product-price">${product.originalPrice ? `<del>${formatPrice(product.originalPrice)}</del>` : ""}${formatPrice(product.price)}</p>
        ${productRating(product)}
      </div>
    </article>
  `).join("");
}

function updateCounts() {
  const cartCount = Object.values(state.cart).reduce((sum, quantity) => sum + quantity, 0);
  elements.cartCount.textContent = cartCount;
  elements.cartCount.hidden = cartCount === 0;
  elements.favoriteCount.textContent = state.favorites.length;
  elements.favoriteCount.hidden = state.favorites.length === 0;
}

function renderCart() {
  const items = Object.entries(state.cart)
    .map(([id, quantity]) => ({ product: state.products.find((item) => item.id === id), quantity }))
    .filter((entry) => entry.product && entry.quantity > 0);
  const count = items.reduce((sum, entry) => sum + entry.quantity, 0);
  const total = items.reduce((sum, entry) => sum + entry.product.price * entry.quantity, 0);
  elements.drawerItemCount.textContent = `(${count})`;
  elements.subtotal.textContent = formatPrice(total);
  elements.cartEmpty.hidden = items.length > 0;
  elements.cartFooter.classList.toggle("is-empty", items.length === 0);
  elements.clearCart.hidden = items.length === 0;
  elements.cartItems.innerHTML = items.map(({ product, quantity }) => `
    <article class="cart-item">
      <img src="${escapeHtml(imageUrl(product, 180))}" alt="" />
      <div>
        <h3>${escapeHtml(product.name)}</h3>
        <p>${escapeHtml(product.category)}</p>
        <div class="quantity-control" aria-label="Quantity for ${escapeHtml(product.name)}">
          <button type="button" aria-label="Remove one ${escapeHtml(product.name)}" data-action="change-quantity" data-id="${escapeHtml(product.id)}" data-delta="-1">−</button>
          <span>${quantity}</span>
          <button type="button" aria-label="Add one ${escapeHtml(product.name)}" data-action="change-quantity" data-id="${escapeHtml(product.id)}" data-delta="1" ${Number.isInteger(product.stockOnHand) && quantity >= product.stockOnHand ? "disabled" : ""}>+</button>
        </div>
      </div>
      <span class="cart-item-price">${formatPrice(product.price * quantity)}</span>
    </article>
  `).join("");
  updateCounts();
}

function persistState() {
  localStorage.setItem(STORAGE_KEYS.cart, JSON.stringify(state.cart));
  localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify(state.favorites));
}

function reconcileCartWithProducts() {
  let changed = false;
  for (const [id, quantity] of Object.entries(state.cart)) {
    const product = state.products.find((item) => item.id === id);
    if (!product || product.stockOnHand === 0) {
      delete state.cart[id];
      changed = true;
    } else if (Number.isInteger(product.stockOnHand) && quantity > product.stockOnHand) {
      state.cart[id] = product.stockOnHand;
      changed = true;
    }
  }
  if (changed) persistState();
  return changed;
}

function showToast(message) {
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  elements.toastRegion.append(toast);
  window.setTimeout(() => toast.remove(), 2600);
}

function addToCart(id) {
  const product = state.products.find((item) => item.id === id);
  if (!product) return;
  if (Number.isInteger(product.stockOnHand) && (state.cart[id] || 0) >= product.stockOnHand) {
    showToast("That is all the stock currently available.");
    return;
  }
  state.cart[id] = (state.cart[id] || 0) + 1;
  persistState();
  renderCart();
  showToast(`${product.name} added to your bag.`);
}

function toggleFavorite(id) {
  const isFavorite = state.favorites.includes(id);
  state.favorites = isFavorite
    ? state.favorites.filter((favoriteId) => favoriteId !== id)
    : [...state.favorites, id];
  persistState();
  renderProducts();
  updateCounts();
  showToast(isFavorite ? "Removed from your saved pieces." : "Saved for later.");
}

function openCart() {
  renderCart();
  elements.overlay.hidden = false;
  requestAnimationFrame(() => elements.overlay.classList.add("visible"));
  elements.cart.classList.add("open");
  elements.cart.setAttribute("aria-hidden", "false");
  document.body.classList.add("drawer-open");
}

function closeCart() {
  elements.overlay.classList.remove("visible");
  elements.cart.classList.remove("open");
  elements.cart.setAttribute("aria-hidden", "true");
  document.body.classList.remove("drawer-open");
  window.setTimeout(() => {
    if (!elements.cart.classList.contains("open")) elements.overlay.hidden = true;
  }, 260);
}

function openQuickView(id) {
  const product = state.products.find((item) => item.id === id);
  if (!product) return;
  const outOfStock = Number.isInteger(product.stockOnHand) && product.stockOnHand === 0;
  elements.quickView.innerHTML = `
    <button class="icon-button quick-view-close" type="button" aria-label="Close details" data-action="close-quick-view">×</button>
    <div class="quick-view-content">
      <img class="quick-view-image" src="${escapeHtml(imageUrl(product, 900))}" alt="${escapeHtml(product.imageAlt)}" />
      <div class="quick-view-copy">
        <p class="product-category">${escapeHtml(product.category)}</p>
        <h2>${escapeHtml(product.name)}</h2>
        <p class="product-price">${product.originalPrice ? `<del>${formatPrice(product.originalPrice)}</del>` : ""}${formatPrice(product.price)}</p>
        <p class="description">${escapeHtml(product.description)}</p>
        ${productRating(product)}
        <button class="button button-dark" type="button" data-action="add-to-cart" data-id="${escapeHtml(product.id)}" ${outOfStock ? "disabled" : ""}>${outOfStock ? "Currently unavailable" : "Add to bag"} <span aria-hidden="true">→</span></button>
      </div>
    </div>`;
  elements.quickView.showModal();
}

function openCheckout() {
  if (DEMO_MODE) {
    showToast("This preview uses sample products. Order requests are not active yet.");
    return;
  }
  if (!state.products.some((product) => (state.cart[product.id] || 0) > 0)) return;
  elements.checkoutError.hidden = true;
  elements.checkoutError.textContent = "";
  elements.checkoutDialog.showModal();
}

function closeCheckout() {
  if (elements.checkoutDialog.open) elements.checkoutDialog.close();
}

async function submitOrder(event) {
  event.preventDefault();
  if (DEMO_MODE || !SUPABASE_READY) {
    elements.checkoutError.textContent = "Order requests are not configured yet.";
    elements.checkoutError.hidden = false;
    return;
  }

  reconcileCartWithProducts();
  renderCart();
  const cartItems = Object.entries(state.cart)
    .filter(([id, quantity]) => quantity > 0 && state.products.some((product) => product.id === id));
  if (!cartItems.length) {
    elements.checkoutError.textContent = "Your bag is empty. Add an available product before requesting an order.";
    elements.checkoutError.hidden = false;
    return;
  }

  const formData = new FormData(elements.checkoutForm);
  const requestKey = elements.checkoutForm.dataset.requestKey || crypto.randomUUID();
  elements.checkoutForm.dataset.requestKey = requestKey;
  const payload = {
    requestKey,
    customerName: formData.get("customerName"),
    phone: formData.get("phone"),
    email: formData.get("email"),
    deliveryAddress: formData.get("deliveryAddress"),
    paymentMethod: formData.get("paymentMethod"),
    privacyConsent: formData.get("privacyConsent") === "on",
    notificationChannels: formData.getAll("notificationChannels"),
    items: cartItems.map(([productId, quantity]) => ({ productId, quantity })),
  };

  elements.checkoutSubmit.disabled = true;
  elements.checkoutSubmit.textContent = "Sending request...";
  elements.checkoutError.hidden = true;
  try {
    const response = await fetch(`${SUPABASE_URL}/functions/v1/create-order`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_ANON_KEY,
      },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    if (!response.ok) {
      const availabilityErrors = new Set([
        "One or more items are no longer available.",
        "One or more items are no longer available in that quantity.",
      ]);
      if (response.status === 409 && availabilityErrors.has(result.error)) {
        const refreshed = await loadProducts();
        if (refreshed) {
          elements.checkoutError.textContent = "The catalogue changed while you were checking out. Your bag has been refreshed; review it before trying again.";
          elements.checkoutError.hidden = false;
          return;
        }
      }
      throw new Error(result.error || "We couldn't send your order request.");
    }

    const orderNumber = result.order && result.order.orderNumber;
    state.cart = {};
    persistState();
    renderCart();
    elements.checkoutForm.reset();
    delete elements.checkoutForm.dataset.requestKey;
    closeCheckout();
    showToast(`${orderNumber ? `Request #${orderNumber} sent.` : "Request received."} The store will contact you to confirm.`);
  } catch (error) {
    elements.checkoutError.textContent = error instanceof Error ? error.message : "We couldn't send your order request. Please try again.";
    elements.checkoutError.hidden = false;
    console.error("Order request failed:", error);
  } finally {
    elements.checkoutSubmit.disabled = false;
    elements.checkoutSubmit.innerHTML = 'Send order request <span aria-hidden="true">→</span>';
  }
}

function handleAction(event) {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const { action, id } = target.dataset;
  if (action === "focus-search") {
    elements.search.focus();
    document.querySelector("#shop").scrollIntoView({ behavior: "smooth" });
  } else if (action === "show-favorites") {
    state.favoritesOnly = !state.favoritesOnly;
    state.category = "All pieces";
    renderTabs();
    renderProducts();
    document.querySelector("#shop").scrollIntoView({ behavior: "smooth" });
  } else if (action === "open-cart") {
    openCart();
  } else if (action === "close-cart") {
    closeCart();
  } else if (action === "toggle-menu") {
    const menu = document.querySelector(".main-nav");
    const isOpen = menu.classList.toggle("open");
    target.setAttribute("aria-expanded", String(isOpen));
  } else if (action === "select-category") {
    state.category = target.dataset.category;
    state.favoritesOnly = false;
    renderTabs();
    renderProducts();
  } else if (action === "toggle-favorite") {
    event.stopPropagation();
    toggleFavorite(id);
  } else if (action === "add-to-cart") {
    event.stopPropagation();
    addToCart(id);
    if (elements.quickView.open) elements.quickView.close();
    openCart();
  } else if (action === "quick-view") {
    openQuickView(id);
  } else if (action === "change-quantity") {
    const next = (state.cart[id] || 0) + Number(target.dataset.delta);
    if (next <= 0) delete state.cart[id];
    else state.cart[id] = next;
    persistState();
    renderCart();
  } else if (action === "clear-cart") {
    state.cart = {};
    persistState();
    renderCart();
    showToast("Your bag has been cleared.");
  } else if (action === "close-quick-view") {
    elements.quickView.close();
  } else if (action === "close-checkout") {
    closeCheckout();
  } else if (action === "checkout") {
    openCheckout();
  }
}

async function loadProducts() {
  try {
    const url = SUPABASE_READY && !DEMO_MODE
      ? `${SUPABASE_URL}/rest/v1/products?select=id,name,category,price_mwk,stock_on_hand,rating,review_count,badge,image_url,image_alt,description&is_active=eq.true&order=sort_order.asc,name.asc`
      : PRODUCT_URL;
    const response = await fetch(url, SUPABASE_READY && !DEMO_MODE
      ? { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` } }
      : undefined);
    if (!response.ok) throw new Error(`Catalog request failed (${response.status}).`);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error("The product catalogue response is invalid.");
    state.products = SUPABASE_READY && !DEMO_MODE
      ? rows.map((row) => ({
        id: row.id,
        name: row.name,
        category: row.category,
        price: Number(row.price_mwk),
        stockOnHand: Number(row.stock_on_hand),
        rating: row.rating === null ? null : Number(row.rating),
        reviewCount: Number(row.review_count),
        badge: row.badge,
        image: row.image_url,
        imageAlt: row.image_alt,
        description: row.description,
      }))
      : rows;
    const cartChanged = reconcileCartWithProducts();
    elements.demoBanner.hidden = !DEMO_MODE;
    renderTabs();
    renderProducts();
    renderCart();
    if (cartChanged) showToast("Unavailable items were removed from your bag.");
    return true;
  } catch (error) {
    elements.demoBanner.hidden = !DEMO_MODE;
    elements.grid.innerHTML = `<p class="empty-results">We couldn't load the collection right now. Please try again later.</p>`;
    console.error("Unable to load the Nthawi's product catalog:", error);
    return false;
  }
}

document.addEventListener("click", handleAction);
document.addEventListener("keydown", (event) => {
  if ((event.key === "Enter" || event.key === " ") && event.target.matches('[data-action="quick-view"]')) {
    event.preventDefault();
    openQuickView(event.target.dataset.id);
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    elements.search.focus();
  }
  if (event.key === "Escape" && elements.cart.classList.contains("open")) closeCart();
});
elements.search.addEventListener("input", (event) => {
  state.query = event.target.value;
  state.favoritesOnly = false;
  renderProducts();
});
elements.sort.addEventListener("change", (event) => {
  state.sort = event.target.value;
  renderProducts();
});
elements.overlay.addEventListener("click", closeCart);
elements.quickView.addEventListener("click", (event) => {
  if (event.target === elements.quickView) elements.quickView.close();
});
elements.checkoutForm.addEventListener("submit", submitOrder);
elements.checkoutDialog.addEventListener("click", (event) => {
  if (event.target === elements.checkoutDialog) closeCheckout();
});
document.querySelector("#newsletter-form").addEventListener("submit", (event) => {
  event.preventDefault();
  showToast("Newsletter signup isn't connected yet.");
});
document.querySelectorAll(".main-nav a").forEach((link) => {
  link.addEventListener("click", () => {
    document.querySelector(".main-nav").classList.remove("open");
    document.querySelector(".menu-toggle").setAttribute("aria-expanded", "false");
  });
});
document.querySelector("#current-year").textContent = new Date().getFullYear();
elements.demoBanner.hidden = !DEMO_MODE;

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch((error) => {
      console.error("Unable to register the offline app shell:", error);
    });
  });
}

loadProducts();
