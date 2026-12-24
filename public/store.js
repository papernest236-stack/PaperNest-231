const money = n => new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format(n);
let products = [];
let cart = JSON.parse(localStorage.getItem("papernest_cart") || "[]");
const $ = id => document.getElementById(id);

function renderProducts(list){
  $("products").innerHTML = list.map(x => `
    <article class="product-card">

      <a href="/product.html?id=${encodeURIComponent(x.id)}"
         class="product-detail-link">

        <div class="product-art">
          ${
            x.image_url
              ? `<img src="${esc(x.image_url)}" alt="${esc(x.name)}">`
              : `<span class="product-placeholder">${esc(x.category || "Paper goods")}</span>`
          }
        </div>

        <div class="product-info">
          <small>${esc(x.category)}</small>
          <h3>${esc(x.name)}</h3>
          <p>${esc(x.description || "Thoughtful stationery for everyday use.")}</p>
        </div>

      </a>

      <div class="product-bottom">
        <strong>${money(x.price)}</strong>
        <button class="add-button" data-add="${x.id}">
          Add to bag +
        </button>
      </div>

    </article>
  `).join("") || "<p class='muted'>No products found. Try another search.</p>";
}

$("productSearch").addEventListener("input", function(e) {
  const query = e.target.value.trim().toLowerCase();

  const filtered = products.filter(product =>
    [product.name, product.category, product.description]
      .some(value => String(value || "").toLowerCase().includes(query))
  );

  renderProducts(filtered);
});

async function loadStore(){
  try{
    const [p,s]=await Promise.all([fetch("/api/products"),fetch("/api/store-settings")]);
    products=await p.json(); const settings=await s.json();
renderProducts(products);
    $("paymentInfo").innerHTML=(settings.qr_image?`<img src="${esc(settings.qr_image)}" alt="UPI payment QR">`:"<p>Payment QR will be added by the store administrator.</p>")+(settings.upi_id?`<strong>UPI ID: ${esc(settings.upi_id)}</strong>`:"");
  }catch(e){$("products").textContent="Unable to load products right now. Please refresh the page.";}
}
function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function renderCart(){
  localStorage.setItem("papernest_cart", JSON.stringify(cart));
  $("cartCount").textContent=cart.reduce((n,x)=>n+x.quantity,0);
  $("cartLines").innerHTML=cart.map(x=>`<div class="cart-line"><span>${esc(x.name)} × ${x.quantity}</span><strong>${money(x.price*x.quantity)}</strong><button data-remove="${x.id}">Remove</button></div>`).join("")||'<p class="muted">Your bag is waiting for something lovely.</p>';
  $("cartTotal").textContent=money(cart.reduce((n,x)=>n+x.price*x.quantity,0));
}
document.addEventListener("click",e=>{
  const add=e.target.closest("[data-add]"); if(add){const p=products.find(x=>x.id===Number(add.dataset.add));const line=cart.find(x=>x.id===p.id);line?line.quantity++:cart.push({...p,quantity:1});renderCart();}
  const rem=e.target.closest("[data-remove]");if(rem){cart=cart.filter(x=>x.id!==Number(rem.dataset.remove));renderCart();}
});
function openCart(){document.body.classList.add("drawer-open");}
function closeCart(){document.body.classList.remove("drawer-open");}
$("cartOpen").onclick=openCart;$("cartClose").onclick=closeCart;$("backdrop").onclick=closeCart;
$("checkoutForm").addEventListener("submit",async e=>{
  e.preventDefault();const total=cart.reduce((n,x)=>n+x.price*x.quantity,0);
  if(total<7999){$("checkoutMessage").textContent="Minimum order value is ₹7,999. Add more items to continue.";return;}
  const form=e.currentTarget, data=new FormData(form);data.append("items",JSON.stringify(cart.map(x=>({id:x.id,quantity:x.quantity}))));
  $("checkoutMessage").textContent="Submitting your order…";
  try{const r=await fetch("/api/orders",{method:"POST",body:data});const result=await r.json();if(!r.ok)throw new Error(result.error||"Could not submit order.");
    $("checkoutMessage").textContent=`Thank you! Order #${result.orderId} has been submitted. Payment is pending manual verification.`;
    cart=[];renderCart();form.reset();
  }catch(err){$("checkoutMessage").textContent=err.message;}
});
loadStore();renderCart();
