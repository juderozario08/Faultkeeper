import * as Sentry from "@sentry/browser";
import "./style.css";

// The official Sentry SDK, pointed at Faultkeeper. Override with VITE_FAULTKEEPER_DSN.
Sentry.init({
  dsn: import.meta.env.VITE_FAULTKEEPER_DSN,
  release: "buggy-shop@1.0.0",
  environment: "demo",
  // Same-origin path the dev server forwards to Faultkeeper, so ad blockers can't drop events.
  tunnel: import.meta.env.DEV ? "/tunnel" : undefined,
  // Dedupe silently drops an error identical to the previous one. In a demo every click
  // should count, so turn it off.
  integrations: (defaults) => defaults.filter((integration) => integration.name !== "Dedupe"),
});

const API = import.meta.env.VITE_API_URL ?? "http://localhost:5175";
const DASHBOARD = "http://localhost:5173/demo";

/** An API failure that carries the server's reason and its Faultkeeper event id. */
class ApiError extends Error {
  constructor(what: string, status: number, detail?: { error?: string; event_id?: string }) {
    super(`${what} failed (HTTP ${status}): ${detail?.error ?? "no details"}`);
    this.name = "ApiError";
    if (detail?.event_id) Sentry.setTag("backend_event_id", detail.event_id);
  }
}

async function failure(what: string, response: Response): Promise<ApiError> {
  const detail = await response.json().catch(() => undefined);
  return new ApiError(what, response.status, detail);
}

interface Product {
  id: string;
  name: string;
  price: number;
  stock: number;
}
interface CartLine {
  id: string;
  qty: number;
}

const cart: CartLine[] = [];
let products: Product[] = [];
const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

function setStatus(text: string, kind: "ok" | "error" = "ok") {
  const el = $("#status");
  el.textContent = text;
  el.className = kind;
}

function renderCart() {
  const list = $("#cart");
  list.innerHTML = cart.length ? "" : "<li class='empty'>Empty</li>";
  for (const line of cart) {
    const product = products.find((p) => p.id === line.id)!;
    const li = document.createElement("li");
    li.textContent = `${line.qty} × ${product.name}: $${(product.price * line.qty).toFixed(2)}`;
    list.append(li);
  }
}

function addToCart(id: string) {
  const line = cart.find((l) => l.id === id);
  if (line) line.qty += 1;
  else cart.push({ id, qty: 1 });
  renderCart();
  setStatus(`Added ${id} to cart`);
}

async function loadProducts() {
  const response = await fetch(`${API}/products`);
  products = await response.json();
  const grid = $("#products");
  grid.innerHTML = "";
  for (const p of products) {
    const card = document.createElement("div");
    card.className = "card";
    const title = document.createElement("h3");
    title.textContent = p.name;
    const info = document.createElement("p");
    info.textContent = `$${p.price.toFixed(2)} · ${p.stock ? `${p.stock} in stock` : "out of stock"}`;
    card.append(title, info);
    const button = document.createElement("button");
    button.textContent = "Add to cart";
    button.onclick = () => addToCart(p.id);
    card.append(button);
    grid.append(card);
  }
  renderCart();
}

async function postCheckout(body: unknown) {
  const response = await fetch(`${API}/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw await failure("Checkout", response);
  return (await response.json()) as { order_id: number; total: number };
}

// ---- Deliberate bugs -------------------------------------------------------

function cartTotal(lines: { product?: Product; qty: number }[]) {
  // BUG: assumes every line has a product
  return lines.reduce((sum, line) => sum + line.product!.price * line.qty, 0);
}

const bugs: Record<string, () => void | Promise<void>> = {
  "null-price": () => {
    setStatus("Calculating total…");
    cartTotal([{ product: products[0], qty: 1 }, { qty: 2 }]);
  },
  promise: () => {
    // BUG: rejected promise nobody awaits
    void new Promise((_, reject) => setTimeout(() => reject(new Error("Payment provider timed out")), 50));
    setStatus("Contacting payment provider…");
  },
  reviews: async () => {
    const response = await fetch(`${API}/products/mouse/reviews`);
    if (!response.ok) throw await failure("Loading reviews", response);
  },
  coupon: async () => {
    await postCheckout({ cart: [{ id: "keyboard", qty: 1 }], coupon: "FREE" });
  },
  stock: async () => {
    await postCheckout({ cart: [{ id: "mouse", qty: 1 }] });
  },
  message: () => {
    Sentry.captureMessage("Inventory sync is lagging behind by 5 minutes", "warning");
    setStatus("Warning logged");
  },
};

// Where each bug shows up in the dashboard.
const BROWSER = `<a href="${DASHBOARD}/buggy-shop/issues" target="_blank" rel="noreferrer">Buggy Shop</a>`;
const SERVER = `<a href="${DASHBOARD}/buggy-shop-api/issues" target="_blank" rel="noreferrer">Buggy Shop API</a>`;

function reported(text: string, kind: "ok" | "error", api: boolean) {
  setStatus(text, kind);
  const where = document.createElement("span");
  where.className = "where";
  where.innerHTML = ` → sent to ${BROWSER}${api ? ` and ${SERVER}` : ""}`;
  $("#status").append(where);
}

document.querySelectorAll<HTMLButtonElement>("[data-bug]").forEach((button) => {
  button.addEventListener("click", () => {
    const run = bugs[button.dataset.bug!];
    const api = button.dataset.api === "true";
    // Async bugs surface as unhandled rejections, which the SDK captures automatically.
    void Promise.resolve()
      .then(run)
      .then(() => reported($("#status").textContent || "Done", "ok", api))
      .catch((error) => {
        reported(String(error.message ?? error), "error", api);
        throw error;
      });
  });
});

$("#checkout").addEventListener("click", async () => {
  try {
    const order = await postCheckout({ cart, coupon: $<HTMLInputElement>("#coupon").value.trim() || undefined });
    cart.length = 0;
    renderCart();
    setStatus(`Order #${order.order_id} placed, total $${order.total.toFixed(2)}`);
  } catch (error) {
    Sentry.captureException(error);
    reported((error as Error).message, "error", true);
  }
});

loadProducts().catch((error) => {
  setStatus("Could not reach the Buggy Shop API on :5175. Is docker compose running?", "error");
  Sentry.captureException(error);
});
