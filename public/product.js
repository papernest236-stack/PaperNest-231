const $ = id => document.getElementById(id);

const money = n => new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0
}).format(Number(n) || 0);

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

async function loadProduct() {
  const container = $("productDetails");
  const productId = new URLSearchParams(location.search).get("id");

  if (!productId) {
    container.textContent = "Product not found.";
    return;
  }

  try {
    const response = await fetch("/api/products");

    if (!response.ok) {
      throw new Error("Unable to load products.");
    }

    const products = await response.json();

    const product = products.find(
      item => String(item.id) === String(productId)
    );

    if (!product) {
      container.textContent = "This product is no longer available.";
      return;
    }

    document.title = `${product.name} | PaperNest`;

    container.innerHTML = `
      <div class="detail-image">
        ${
          product.image_url
            ? `<img src="${esc(product.image_url)}" alt="${esc(product.name)}">`
            : `<span class="detail-placeholder">${esc(product.category || "Paper goods")}</span>`
        }
      </div>

      <div class="detail-info">
        <p class="eyebrow">${esc(product.category || "Paper goods")}</p>

        <h1>${esc(product.name)}</h1>

        <div class="detail-price">${money(product.price)}</div>

        <p class="detail-description">
          ${esc(product.description || "Thoughtful stationery for everyday use.")}
        </p>

        <button class="primary-button" id="addProduct">
          Add to bag +
        </button>

        <p class="detail-message" id="detailMessage"></p>
      </div>
    `;

    $("addProduct").addEventListener("click", () => {
      try {
        const savedCart = JSON.parse(
          localStorage.getItem("papernest_cart") || "[]"
        );

        const existing = savedCart.find(
          item => String(item.id) === String(product.id)
        );

        if (existing) {
          existing.quantity += 1;
        } else {
          savedCart.push({
            ...product,
            quantity: 1
          });
        }

        localStorage.setItem(
          "papernest_cart",
          JSON.stringify(savedCart)
        );

        $("detailMessage").textContent =
          "Added to your bag successfully!";

      } catch (error) {
        $("detailMessage").textContent =
          "Unable to add product. Please try again.";
      }
    });

  } catch (error) {
    container.textContent = error.message;
  }
}

loadProduct();
