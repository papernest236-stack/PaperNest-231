const $ = id => document.getElementById(id);

const money = n => new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0
}).format(Number(n) || 0);

const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
}[c]));

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }

  return data;
}

// DASHBOARD
async function showDashboard() {
  $("loginPanel").hidden = true;
  $("dashboard").hidden = false;
  await loadOrders();
  await loadProducts();
}

// SESSION CHECK
async function check() {
  try {
    const session = await api("/api/admin/me");

    if (session.loggedIn) {
      await showDashboard();
    }
  } catch (error) {
    console.error(error);
  }
}

// LOGIN
$("loginForm").onsubmit = async event => {
  event.preventDefault();

  const form = new FormData(event.currentTarget);

  try {
    await api("/api/admin/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        username: form.get("username"),
        password: form.get("password")
      })
    });

    $("loginMessage").textContent = "";
    await showDashboard();

  } catch (error) {
    $("loginMessage").textContent = error.message;
  }
};

// LOGOUT
$("logout").onclick = async () => {
  try {
    await api("/api/admin/logout", {
      method: "POST"
    });

    location.reload();

  } catch (error) {
    alert(error.message);
  }
};

// LOAD ORDERS
async function loadOrders() {
  try {
    const orders = await api("/api/admin/orders");

    $("orders").innerHTML = orders.length
      ? orders.map(order => `
        <article class="order">

          <div class="status">
            ${esc(order.status)} · Order #${esc(order.id)}
          </div>

          <h3>
            ${esc(order.customer_name)}
            — ${money(order.subtotal)}
          </h3>

          <p class="muted">
            ${esc(order.phone)}<br>
            ${esc(order.address)}<br>
            UTR: ${esc(order.utr)}<br>
            ${new Date(order.created_at).toLocaleString()}
          </p>

          <p>
            ${(order.items || []).map(item => `
              ${esc(item.name)} × ${esc(item.quantity)}
              (${money(item.price * item.quantity)})
            `).join("<br>")}
          </p>

          <a href="${esc(order.payment_image)}"
             target="_blank"
             rel="noopener">
             Open payment screenshot
          </a>

          <img
            src="${esc(order.payment_image)}"
            alt="Payment screenshot"
          >

          <div class="order-actions">

            <button
              data-status="verified"
              data-id="${esc(order.id)}">
              Mark verified
            </button>

            <button
              data-status="rejected"
              data-id="${esc(order.id)}">
              Reject
            </button>

          </div>

        </article>
      `).join("")
      : "<p class='muted'>No orders yet.</p>";

  } catch (error) {
    $("orders").textContent = error.message;
  }
}

// VERIFY / REJECT
$("orders").addEventListener("click", async event => {
  const button = event.target.closest("[data-status]");

  if (!button) return;

  const status = button.dataset.status;
  const orderId = button.dataset.id;

  const message = status === "verified"
    ? "Kya tumne actual bank/UPI account mein payment confirm kar li hai?"
    : "Kya tum is order ko reject karna chahti ho?";

  if (!confirm(message)) return;

  try {
    button.disabled = true;

    const result = await api(
      `/api/admin/orders/${encodeURIComponent(orderId)}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ status })
      }
    );

    alert(`Order #${result.id} status updated: ${result.status}`);

    await loadOrders();

  } catch (error) {
    alert("Status update failed: " + error.message);

  } finally {
    button.disabled = false;
  }
});

// UPI SETTINGS + QR IMAGE
$("settingsForm").onsubmit = async event => {
  event.preventDefault();

  const button = event.currentTarget.querySelector("button");

  try {
    button.disabled = true;

    await api("/api/admin/settings", {
      method: "POST",
      body: new FormData(event.currentTarget)
    });

    $("settingsMessage").textContent =
      "Settings saved successfully!";

  } catch (error) {
    $("settingsMessage").textContent = error.message;

  } finally {
    button.disabled = false;
  }
};

let adminProducts = [];

async function loadProducts() {
  try {
    adminProducts = await api("/api/products");

    $("productList").innerHTML = adminProducts.length
      ? adminProducts.map(product => `
        <article class="order">
          <h3>${esc(product.name)}</h3>
          <p>${money(product.price)} · ${esc(product.category)}</p>
          <button type="button" data-edit-product="${esc(product.id)}">
            Edit product
          </button>
<button
  type="button"
  data-delete-product="${esc(product.id)}">
  Delete product
</button>
          
        </article>
      `).join("")
      : "<p>No products added yet.</p>";

  } catch (error) {
    $("productList").textContent = error.message;
  }
}

$("productList").addEventListener("click", event => {
  const button = event.target.closest("[data-edit-product]");
  if (!button) return;

  const product = adminProducts.find(
    item => String(item.id) === button.dataset.editProduct
  );

  if (!product) return;

  const form = $("productForm");

  form.elements.name.value = product.name || "";
  form.elements.category.value = product.category || "Stationery";
  form.elements.price.value = product.price ?? "";
  form.elements.description.value = product.description || "";

  $("productMessage").textContent =
    "Editing: " + product.name + ". Update details and save.";

  form.dataset.editId = product.id;

  form.querySelector("button").textContent = "Update product";

  form.scrollIntoView({ behavior: "smooth" });
});

// DELETE PRODUCT
$("productList").addEventListener("click", async event => {
  const button = event.target.closest("[data-delete-product]");

  if (!button) return;

  const productId = button.dataset.deleteProduct;

  const confirmed = confirm(
    "Are you sure you want to remove this product from the store?"
  );

  if (!confirmed) return;

  try {
    button.disabled = true;

    await api(
      `/api/admin/products/${encodeURIComponent(productId)}`,
      { method: "DELETE" }
    );

    alert("Product removed successfully!");

    await loadProducts();

  } catch (error) {
    alert("Delete failed: " + error.message);
    button.disabled = false;
  }
});

// ADD / UPDATE PRODUCT
$("productForm").onsubmit = async event => {
  event.preventDefault();

  const form = event.currentTarget;
  const button = form.querySelector("button");
  const editId = form.dataset.editId;

  try {
    button.disabled = true;

    $("productMessage").textContent =
      editId ? "Updating product..." : "Uploading product...";

    await api(
      editId
        ? `/api/admin/products/${encodeURIComponent(editId)}`
        : "/api/admin/products",
      {
        method: editId ? "PATCH" : "POST",
        body: new FormData(form)
      }
    );

    $("productMessage").textContent = editId
      ? "Product updated successfully!"
      : "Product added successfully!";

    delete form.dataset.editId;
    form.reset();

    button.textContent = "Add product";

    await loadProducts();

  } catch (error) {
    $("productMessage").textContent = error.message;

  } finally {
    button.disabled = false;
  }
};

// CANCEL PRODUCT EDIT
$("cancelEdit").onclick = () => {
  const form = $("productForm");

  delete form.dataset.editId;
  form.reset();

  form.querySelector("button[type='submit']").textContent = "Add product";

  $("cancelEdit").hidden = true;
  $("cancelEdit").hidden = false;
  $("productMessage").textContent = "";
};

