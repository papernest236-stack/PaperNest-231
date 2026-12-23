const $=id=>document.getElementById(id);
const money=n=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format(n);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function api(url,options={}){const r=await fetch(url,options);const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||"Request failed");return data;}
async function showDashboard(){ $("loginPanel").hidden=true;$("dashboard").hidden=false;await loadOrders();}
async function check(){try{const s=await api("/api/admin/me");if(s.loggedIn)showDashboard();}catch{}}
$("loginForm").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{await api("/api/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:f.get("username"),password:f.get("password")})});showDashboard();}catch(err){$("loginMessage").textContent=err.message;}};
$("logout").onclick=async()=>{await api("/api/admin/logout",{method:"POST"});location.reload();};
async function loadOrders(){try{const orders=await api("/api/admin/orders");$("orders").innerHTML=orders.length?orders.map(o=>`<article class="order"><div class="status">${esc(o.status)} · Order #${o.id}</div><h3>${esc(o.customer_name)} — ${money(o.subtotal)}</h3><p class="muted">${esc(o.phone)}<br>${esc(o.address)}<br>UTR: ${esc(o.utr)}<br>${new Date(o.created_at).toLocaleString()}</p><p>${(o.items||[]).map(x=>`${esc(x.name)} × ${x.quantity} (${money(x.price*x.quantity)})`).join("<br>")}</p><a href="${esc(o.payment_image)}" target="_blank" rel="noopener">Open payment screenshot</a><img src="${esc(o.payment_image)}" alt="Payment screenshot"><div class="order-actions"><button data-status="verified" data-id="${o.id}">Mark verified</button><button data-status="rejected" data-id="${o.id}">Reject</button></div></article>`).join(""):"<p class='muted'>No orders yet.</p>";}catch(e){$("orders").textContent=e.message;}}
$("orders").addEventListener("click",async e=>{const b=e.target.closest("[data-status]");if(!b)return;if(!confirm("Have you checked the actual UPI/bank account? Only verify after confirming the payment."))return;try{await api(`/api/admin/orders/${b.dataset.id}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({status:b.dataset.status})});loadOrders();}catch(err){alert(err.message);}});
$("settingsForm").onsubmit=async e=>{e.preventDefault();try{const d=new FormData(e.currentTarget);await api("/api/admin/settings",{method:"POST",body:d});$("settingsMessage").textContent="Settings saved."; }catch(err){$("settingsMessage").textContent=err.message;}};
$("productForm").onsubmit=async e=>{
  e.preventDefault();
  const f=new FormData(e.currentTarget);
  try{
    await api("/api/admin/products",{
      method:"POST",
      body:f
    });
    $("productMessage").textContent="Product added successfully!";
    e.currentTarget.reset();
  }catch(err){
    $("productMessage").textContent=err.message;
  }
};
