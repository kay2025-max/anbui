import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const $ = (id) => document.getElementById(id);
const configured = SUPABASE_URL.startsWith("https://") && !SUPABASE_URL.includes("YOUR-PROJECT") && !SUPABASE_ANON_KEY.includes("YOUR_");
const supabase = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
let currentUser = null, products = [], authMode = "signin", selectedFilter = (()=>{try{return sessionStorage.getItem("anbui-filter")||"all"}catch{return "all"}})(), searchTerm = "", currentRole = "customer";
let currentOrderBasePrice=0, appliedCouponCode="";

const money = (n) => new Intl.NumberFormat("vi-VN").format(n) + "đ";
const toast = (message) => { $("toast").textContent = message; $("toast").classList.remove("hidden"); setTimeout(()=>$("toast").classList.add("hidden"),3500); };
const notice = (id, message) => { $(id).textContent = message; $(id).classList.remove("hidden"); };
const showModal = (id) => $(id).classList.remove("hidden");
const hideModal = (id) => $(id).classList.add("hidden");

async function setSession(user) {
  currentUser = user;
  $("open-auth").classList.toggle("hidden", !!user);
  $("account-menu-toggle").classList.toggle("hidden", !user);
  $("wallet-label").textContent = user ? "Đang tải ví…" : "Ví: —";
  if(!user){$("account-menu").classList.add("hidden");$("account-menu-toggle").setAttribute("aria-expanded","false");}
  if (user) { renderProfile(user); loadWallet(); loadOrders(); loadDepositHistory(); await loadRole(); if(currentRole==="admin") await loadAdminDashboard(); }
  else { currentRole="customer"; $("admin-nav").classList.add("hidden"); $("wallet-label").textContent = "Ví: —"; $("orders-list").innerHTML = '<p class="muted">Đăng nhập để xem đơn hàng.</p>'; $("deposit-history").innerHTML = '<p class="muted">Đăng nhập để xem lịch sử nạp.</p>'; $("profile-name").textContent="Chưa đăng nhập"; $("profile-email").textContent="Đăng nhập để xem thông tin."; $("account-balance").textContent="—"; $("profile-avatar").src="https://www.gravatar.com/avatar/?d=mp"; $("avatar-file").value=""; }
}
async function loadRole(){ if(!supabase||!currentUser)return; const {data,error}=await supabase.from("profiles").select("role").eq("id",currentUser.id).single(); currentRole=error?"customer":data.role; $("admin-nav").classList.toggle("hidden",currentRole!=="admin"); if(location.hash==="#admin"&&currentRole!=="admin")location.hash="#home"; }
$("avatar-file")?.addEventListener("change",async e=>{const file=e.target.files?.[0];if(!file)return;if(!currentUser||!supabase)return notice("avatar-result","Vui lòng đăng nhập trước.");if(!["image/jpeg","image/png","image/webp"].includes(file.type))return notice("avatar-result","Chỉ hỗ trợ JPG, PNG hoặc WebP.");if(file.size>3*1024*1024)return notice("avatar-result","Ảnh đại diện tối đa 3MB.");const ext=file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg";const path=currentUser.id+"/avatar-"+Date.now()+"."+ext;notice("avatar-result","Đang tải ảnh lên…");const {error:uploadError}=await supabase.storage.from("avatars").upload(path,file,{upsert:true,contentType:file.type,cacheControl:"3600"});if(uploadError)return notice("avatar-result","Tải ảnh thất bại: "+uploadError.message);const {data}=supabase.storage.from("avatars").getPublicUrl(path);const {error:updateError}=await supabase.auth.updateUser({data:{avatar_url:data.publicUrl}});if(updateError)return notice("avatar-result","Ảnh đã tải lên nhưng chưa cập nhật hồ sơ: "+updateError.message);$("profile-avatar").src=data.publicUrl;notice("avatar-result","Đã cập nhật ảnh đại diện.");});
function renderProfile(user) { const m=user.user_metadata||{}; const name=m.full_name||m.name||user.email?.split("@")[0]||"Thành viên"; const avatar=m.avatar_url||m.picture||"https://www.gravatar.com/avatar/?d=mp"; $("profile-name").textContent=name; $("profile-email").textContent=user.email||""; $("profile-avatar").src=avatar; $("menu-name").textContent=name; $("menu-user-id").textContent=user.id; $("menu-email").textContent=user.email||""; $("menu-avatar").src=avatar; }
async function loadDepositHistory(){if(!supabase||!currentUser)return;const {data,error}=await supabase.from("deposit_requests").select("id,deposit_code,amount,status,created_at,paid_at").order("created_at",{ascending:false}).limit(30);if(error){$("deposit-history").innerHTML='<p class="muted">Không tải được lịch sử nạp: '+escapeHtml(error.message)+'</p>';return;}const labels={pending:"Chờ xác nhận",paid:"Đã cộng tiền",expired:"Hết hạn",cancelled:"Đã từ chối"};$("deposit-history").innerHTML=data?.length?data.map(d=>'<div class="order-row"><span>'+escapeHtml(d.deposit_code)+' · '+new Date(d.created_at).toLocaleString("vi-VN")+'</span><span>'+money(d.amount)+' · '+(labels[d.status]||escapeHtml(d.status))+'</span></div>').join(""):'<p class="muted" style="padding:16px">Chưa có yêu cầu nạp tiền.</p>';}
async function loadWallet() {
  if (!supabase || !currentUser) return;
  const { data, error } = await supabase.from("profiles").select("wallet_balance").eq("id", currentUser.id).single();
  $("wallet-label").textContent = error ? "Ví: lỗi tải" : "Ví: " + money(data.wallet_balance); $("account-balance").textContent=error?"Lỗi tải":money(data.wallet_balance); $("menu-balance").textContent=error?"Lỗi tải":money(data.wallet_balance);
}
async function loadProducts() {
  if (!supabase) { $("product-grid").innerHTML = '<div class="empty">Website đã có giao diện. Hãy cấu hình Supabase trong config.js và chạy supabase/schema.sql để tải sản phẩm.</div>'; return; }
  const { data, error } = await supabase.from("products").select("id,name,description,price,category,active,image_url").eq("active",true).order("created_at",{ascending:false});
  if (error) { $("product-grid").innerHTML = '<div class="empty">Không tải được sản phẩm. Kiểm tra schema và quyền truy cập Supabase.</div>'; return; }
  products = data || []; refreshSearchSuggestions(); document.querySelectorAll(".filter").forEach(b=>b.classList.toggle("active",b.dataset.filter===selectedFilter)); renderProducts();
}
function renderProducts() {
  $("gamepass-category-intro")?.classList.toggle("hidden",selectedFilter!=="item");
  $("service-category-intro")?.classList.toggle("hidden",selectedFilter!=="service");
  const list = products.filter(p => (selectedFilter === "all" || (selectedFilter === "favorites" ? savedProducts.has(String(p.id)) : p.category === selectedFilter)) && (p.name + " " + (p.description || "")).toLowerCase().includes(searchTerm));
  $("product-grid").innerHTML = list.length ? list.map(p => {
    const icon = p.category === "robux" ? "R$" : p.category === "service" ? "⚡" : p.category === "account" ? "ACC" : "✦";
    const tag = p.category === "robux" ? "ROBUX" : p.category === "service" ? "CÀY THUÊ" : p.category === "account" ? "ACC ROBLOX" : "SẢN PHẨM";
    return '<article class="product"><div class="product-image-wrap">'+(p.image_url?'<img class="product-image" src="'+escapeHtml(p.image_url)+'" alt="'+escapeHtml(p.name)+'" loading="lazy" onerror="this.onerror=null;this.remove();this.parentElement.classList.add(\'image-missing\')">':'<div class="product-image-fallback product-fallback-'+p.category+'"><span>'+icon+'</span><small>ANBUI · ROBLOX</small></div>')+'<span class="product-image-tag">'+tag+'</span></div><div class="product-content"><h3>'+escapeHtml(p.name)+'</h3><p>'+escapeHtml(p.description || "Sản phẩm tại ANBUI STORE.")+'</p><button type="button" class="detail-link" data-detail="'+escapeHtml(p.id)+'">Xem chi tiết →</button><div class="product-bottom"><span class="price">'+money(p.price)+'</span><button class="btn btn-primary buy-btn" data-buy="'+p.id+'">Đặt mua</button></div></div></article>';
  }).join("") : '<div class="empty">Chưa có sản phẩm trong danh mục này.</div>';
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
async function loadOrders() {
  if (!supabase || !currentUser) return;
  const { data, error } = await supabase.from("orders").select("id,product_name,amount,status,created_at,category,delivered_username,delivered_password").order("created_at",{ascending:false}).limit(100);
  if (error) { $("orders-list").innerHTML = '<p class="muted">Không tải được đơn hàng.</p>'; $("account-purchases-history").innerHTML='<tr><td colspan="4">Không tải được lịch sử tài khoản.</td></tr>'; return; }
  const orders=data||[];
  const accountOrders=orders.filter(o=>o.category==="account");
  const regularOrders=orders.filter(o=>o.category!=="account");
  $("orders-list").innerHTML=regularOrders.length?regularOrders.map(o=>'<div class="order-row customer-order"><div><b>'+escapeHtml(o.product_name)+'</b><small>'+new Date(o.created_at).toLocaleString("vi-VN")+' · '+escapeHtml(statusLabel[o.status]||o.status)+'</small></div><span>'+money(o.amount)+'</span></div>').join(""):'<p class="muted">Chưa có đơn hàng khác.</p>';
  $("account-purchases-history").innerHTML=accountOrders.length?accountOrders.map(o=>'<tr><td><strong>'+escapeHtml(o.product_name)+'</strong><small class="account-history-date">'+new Date(o.created_at).toLocaleString("vi-VN")+'</small></td><td><strong>#ID: '+escapeHtml(o.id.slice(0,8))+'</strong></td><td>'+(o.delivered_username&&o.delivered_password?'<div class="account-credential"><span>Tài khoản: <b>'+escapeHtml(o.delivered_username)+'</b><button type="button" class="copy-inline" data-copy-account="'+escapeHtml(o.delivered_username)+'">Sao chép</button></span><span>Mật khẩu: <b>'+escapeHtml(o.delivered_password)+'</b><button type="button" class="copy-inline" data-copy-account="'+escapeHtml(o.delivered_password)+'">Sao chép</button></span></div><button type="button" class="btn btn-outline copy-account-pair" data-copy-account="'+escapeHtml(o.delivered_username+"\n"+o.delivered_password)+'">Sao chép TK &amp; MK</button>':'<span class="delivery-pending">'+(o.status==="cancelled"?"Đơn đã hủy":"Shop đang chuẩn bị thông tin tài khoản.")+'</span>')+'</td><td><strong>'+money(o.amount)+'</strong><small>'+escapeHtml(statusLabel[o.status]||o.status)+'</small></td></tr>').join(""):'<tr><td colspan="4" class="muted">Bạn chưa mua tài khoản Roblox nào.</td></tr>';
}
function openAuth() { authMode = "signin"; updateAuthMode(); showModal("auth-modal"); }
function updateAuthMode() { $("auth-title").textContent = authMode === "signin" ? "Đăng nhập" : "Tạo tài khoản"; $("auth-submit").textContent = authMode === "signin" ? "Đăng nhập" : "Đăng ký"; $("toggle-auth").textContent = authMode === "signin" ? "Chưa có tài khoản? Đăng ký" : "Đã có tài khoản? Đăng nhập"; }
$("open-auth").addEventListener("click",openAuth);
$("sign-out").addEventListener("click",async()=>{await supabase?.auth.signOut();setSession(null);toast("Đã đăng xuất.");});
$("toggle-auth").addEventListener("click",()=>{authMode=authMode==="signin"?"signup":"signin";updateAuthMode();});
$("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!supabase) return notice("auth-message", "Website chưa được cấu hình Supabase.");

  const email = $("auth-email").value.trim().toLowerCase();
  const password = $("auth-password").value;
  const message = $("auth-message");
  message.textContent = "";
  message.classList.add("hidden");

  if (!email || !password) return notice("auth-message", "Vui lòng nhập email và mật khẩu.");
  if (authMode === "signup" && password.length < 6) {
    return notice("auth-message", "Mật khẩu cần có ít nhất 6 ký tự.");
  }

  const submit = $("auth-submit");
  submit.disabled = true;
  const originalText = submit.textContent;
  submit.textContent = authMode === "signin" ? "Đang đăng nhập…" : "Đang tạo tài khoản…";

  try {
    const result = authMode === "signin"
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password, options: { data: { name: email.split("@")[0] } } });

    if (result.error) {
      const raw = result.error.message || "";
      const friendly = /invalid login credentials/i.test(raw)
        ? "Email hoặc mật khẩu không đúng. Nếu vừa đăng ký, hãy kiểm tra xác nhận email hoặc tắt Confirm email trong Supabase."
        : /already registered|user already registered/i.test(raw)
          ? "Email này đã có tài khoản. Hãy chuyển sang Đăng nhập."
          : /password/i.test(raw)
            ? "Mật khẩu chưa hợp lệ. Hãy dùng ít nhất 6 ký tự."
            : raw;
      return notice("auth-message", friendly);
    }

    if (authMode === "signup" && !result.data.session) {
      return notice("auth-message", "Tạo tài khoản thành công nhưng Supabase vẫn yêu cầu xác nhận email. Hãy tắt Authentication → Sign In / Providers → Email → Confirm email để đăng nhập tự động.");
    }

    const user = result.data.user || result.data.session?.user;
    if (!user) return notice("auth-message", "Không lấy được thông tin tài khoản. Vui lòng thử lại.");

    await setSession(user);
    hideModal("auth-modal");
    toast(authMode === "signup" ? "Đăng ký và đăng nhập thành công!" : "Đăng nhập thành công!");
  } catch (err) {
    notice("auth-message", err.message || "Có lỗi kết nối. Vui lòng thử lại.");
  } finally {
    submit.disabled = false;
    submit.textContent = originalText;
  }
});
$("google-auth").addEventListener("click",async()=>{if(!supabase)return notice("auth-message","Chưa cấu hình Supabase.");const {error}=await supabase.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.origin+location.pathname}});if(error)notice("auth-message",error.message);});
$("deposit-form").addEventListener("submit",async e=>{
  e.preventDefault();if(!currentUser){openAuth();return;}
  const amount=Number($("deposit-amount").value);if(!Number.isSafeInteger(amount)||amount<10000)return notice("deposit-result","Số tiền nạp tối thiểu là 10.000đ.");
  const button=$("deposit-form").querySelector("button[type=submit]");const original=button.textContent;button.disabled=true;button.textContent="Đang tạo mã...";
  const {data,error}=await supabase.rpc("create_deposit_request",{p_amount:amount});
  button.disabled=false;button.textContent=original;
  if(error)return notice("deposit-result",error.message);
  const d=Array.isArray(data)?data[0]:data;
  notice("deposit-result","Đã tạo yêu cầu nạp "+money(amount)+". Mã chuyển khoản: "+d.deposit_code); $("payment-instructions").innerHTML="<b>Số tiền:</b> "+money(amount)+"<br><b>"+escapeHtml(d.deposit_code)+"</b> <button type=\"button\" class=\"copy-inline\" data-copy-text=\""+escapeHtml(d.deposit_code)+"\">Sao chép nội dung</button><br><small>Chỉ cộng tiền sau khi hệ thống xác minh giao dịch.</small>";
});
const productSearch = $("product-search");
if (productSearch) productSearch.addEventListener("input", () => { searchTerm = productSearch.value.trim().toLowerCase(); renderProducts(); });
document.getElementById("account-menu-toggle")?.addEventListener("click",()=>{const menu=$("account-menu"),open=menu.classList.contains("hidden");menu.classList.toggle("hidden",!open);$("account-menu-toggle").setAttribute("aria-expanded",String(open));});
document.addEventListener("click",e=>{if(!e.target.closest(".account-menu-wrap")){$("account-menu")?.classList.add("hidden");$("account-menu-toggle")?.setAttribute("aria-expanded","false");}});
document.addEventListener("click",e=>{
  const menuLink=e.target.closest("#account-menu a");if(menuLink){$("account-menu").classList.add("hidden");$("account-menu-toggle").setAttribute("aria-expanded","false");}
  const close=e.target.closest("[data-close]");if(close){hideModal("auth-modal");hideModal("order-modal");}
  const filter=e.target.closest("[data-filter]");if(filter){selectedFilter=filter.dataset.filter;try{sessionStorage.setItem("anbui-filter",selectedFilter)}catch{}document.querySelectorAll(".filter").forEach(b=>b.classList.toggle("active",b===filter));renderProducts();}
  const jump=e.target.closest("[data-jump-filter]");if(jump){selectedFilter=jump.dataset.jumpFilter;try{sessionStorage.setItem("anbui-filter",selectedFilter)}catch{}document.querySelectorAll(".filter").forEach(b=>b.classList.toggle("active",b.dataset.filter===selectedFilter));renderProducts();}
  const buy=e.target.closest("[data-buy]");if(buy){const p=products.find(x=>x.id===buy.dataset.buy);if(!p)return;const gamepass=p.category==="item";$("order-modal").classList.toggle("gamepass-order-modal",gamepass);$("order-eyebrow").textContent=gamepass?"THÔNG BÁO":"CONFIRM ORDER";$("order-title").textContent=gamepass?"Thông báo":p.name;$("gamepass-order-banner").classList.toggle("hidden",!gamepass);$("gamepass-pay-label").classList.toggle("hidden",!gamepass);$("gamepass-order-name").textContent=money(p.price)+" · "+p.name;$("order-product-id").value=p.id;currentOrderBasePrice=Number(p.price);appliedCouponCode="";$("order-coupon-code").value="";$("order-coupon-result").textContent="";$("order-coupon-result").classList.add("hidden");$("order-price").textContent=money(p.price);$("order-total").textContent=money(p.price);$("order-discount").textContent=money(0);$("order-note-label").classList.toggle("hidden",p.category!=="service");$("order-note").placeholder=p.category==="service"?"Mô tả mục tiêu cày thuê và yêu cầu (không nhập mật khẩu / Backup Code)":"Mô tả yêu cầu";document.querySelector(".coupon-entry")?.classList.toggle("hidden",gamepass);document.querySelector(".order-summary")?.classList.toggle("gamepass-summary",gamepass);$("roblox-username").placeholder=gamepass?"Ví dụ: ten_tai_khoan":"Nhập username Roblox";$("order-form").querySelector("button[type=submit]").textContent=gamepass?"MUA NGAY":"Xác nhận đặt hàng";$("order-message").classList.add("hidden");showModal("order-modal");}
});
$("change-password-form")?.addEventListener("submit",async e=>{e.preventDefault();if(!currentUser)return notice("password-result","Vui lòng đăng nhập trước.");const p=$("new-password").value,confirm=$("confirm-password").value;if(p.length<8)return notice("password-result","Mật khẩu cần ít nhất 8 ký tự.");if(p!==confirm)return notice("password-result","Hai mật khẩu không khớp.");const button=e.currentTarget.querySelector("button");button.disabled=true;const {error}=await supabase.auth.updateUser({password:p});button.disabled=false;if(error)return notice("password-result","Không đổi được mật khẩu: "+error.message);e.currentTarget.reset();notice("password-result","Đã cập nhật mật khẩu thành công.");});
$("apply-coupon")?.addEventListener("click",async()=>{if(!currentUser){hideModal("order-modal");openAuth();return;}const code=$("order-coupon-code").value.trim().toUpperCase();if(!code)return notice("order-coupon-result","Nhập mã giảm giá trước.");const {data,error}=await supabase.rpc("preview_coupon",{p_code:code,p_product_price:currentOrderBasePrice});if(error)return notice("order-coupon-result",error.message);const row=Array.isArray(data)?data[0]:data;if(!row)return notice("order-coupon-result","Không xác thực được mã.");appliedCouponCode=code;$("order-discount").textContent="-"+money(row.discount_amount);$("order-total").textContent=money(row.final_amount);notice("order-coupon-result","Áp dụng thành công! Tiết kiệm "+money(row.discount_amount)+".");});
$("order-coupon-code")?.addEventListener("input",()=>{appliedCouponCode="";$("order-discount").textContent=money(0);$("order-total").textContent=money(currentOrderBasePrice);$("order-coupon-result").classList.add("hidden");});
$("order-form").addEventListener("submit",async e=>{
  e.preventDefault();if(!currentUser){hideModal("order-modal");openAuth();return;}
  const {data,error}=await supabase.rpc("place_order",{p_product_id:$("order-product-id").value,p_roblox_username:$("roblox-username").value.trim(),p_note:$("order-note").value.trim(),p_coupon_code:appliedCouponCode||null});
  if(error)return notice("order-message",error.message);
  notice("order-message","Đặt hàng thành công! Mã đơn: "+data);await loadWallet();await loadOrders();
});
$("year").textContent=new Date().getFullYear();
document.querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",()=>{hideModal("auth-modal");hideModal("order-modal");}));
if(supabase){
  supabase.auth.onAuthStateChange((_event,session)=>{ setTimeout(()=>{ void setSession(session?.user||null); },0); });
  supabase.auth.getSession().then(({data})=>setSession(data.session?.user||null));
}
loadProducts();


let adminUsersCache=[], adminOrdersCache=[], adminProductsCache=[], adminCouponsCache=[];

async function loadAdminCoupons(){
 const host=$("admin-coupons");if(!host||!supabase||currentRole!=="admin")return;
 host.innerHTML='<p class="muted">Đang tải mã giảm giá…</p>';
 const {data,error}=await supabase.from("coupons").select("id,code,discount_type,discount_value,min_order,max_discount,usage_limit,used_count,expires_at,active").order("created_at",{ascending:false});
 if(error){host.innerHTML='<p class="notice">Không tải được mã giảm giá: '+escapeHtml(error.message)+'</p>';return;}
 adminCouponsCache=data||[];
 host.innerHTML=adminCouponsCache.length?'<table class="admin-table"><thead><tr><th>Mã</th><th>Ưu đãi</th><th>Lượt dùng</th><th>Hạn dùng</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>'+adminCouponsCache.map(c=>'<tr><td><b>'+escapeHtml(c.code)+'</b></td><td>'+(c.discount_type==="percent"?c.discount_value+"%":money(c.discount_value))+'<br><small>Tối thiểu '+money(c.min_order)+'</small></td><td>'+c.used_count+'/'+(c.usage_limit??"∞")+'</td><td>'+(c.expires_at?new Date(c.expires_at).toLocaleString("vi-VN"):"Không giới hạn")+'</td><td>'+(c.active?'<span class="admin-role">Đang bật</span>':'<span class="muted">Đã tắt</span>')+'</td><td><button class="btn btn-outline" data-coupon-toggle="'+c.id+'">'+(c.active?"Tắt":"Bật")+'</button> <button class="btn btn-danger" data-coupon-delete="'+c.id+'">Xóa</button></td></tr>').join("")+'</tbody></table>':'<p class="muted admin-empty">Chưa có mã giảm giá.</p>';
}
$("admin-coupon-form")?.addEventListener("submit",async e=>{
 e.preventDefault();if(currentRole!=="admin")return notice("admin-coupon-result","Không có quyền quản trị.");
 const type=$("coupon-type").value,value=Number($("coupon-value").value),min=Number($("coupon-min").value||0),limit=$("coupon-limit").value?Number($("coupon-limit").value):null,max=$("coupon-max").value?Number($("coupon-max").value):null,expiry=$("coupon-expiry").value;
 if(!Number.isSafeInteger(value)||value<1||(type==="percent"&&value>100)||!Number.isSafeInteger(min)||min<0)return notice("admin-coupon-result","Giá trị mã giảm giá không hợp lệ.");
 const payload={code:$("coupon-code").value.trim().toUpperCase(),discount_type:type,discount_value:value,min_order:min,usage_limit:limit,max_discount:max,expires_at:expiry?new Date(expiry).toISOString():null,active:true};
 const {error}=await supabase.from("coupons").insert(payload);
 if(error)return notice("admin-coupon-result","Không tạo được mã: "+error.message);
 notice("admin-coupon-result","Đã tạo mã "+payload.code+".");e.currentTarget.reset();await loadAdminCoupons();
});
$("admin-coupons")?.addEventListener("click",async e=>{
 const toggle=e.target.closest("[data-coupon-toggle]"),del=e.target.closest("[data-coupon-delete]");if(!toggle&&!del)return;
 const id=(toggle||del).dataset.couponToggle||(toggle||del).dataset.couponDelete;
 const c=adminCouponsCache.find(x=>x.id===id);if(!c)return;
 if(del&&!confirm("Xóa mã "+c.code+"?"))return;
 const result=toggle?await supabase.from("coupons").update({active:!c.active}).eq("id",c.id):await supabase.from("coupons").delete().eq("id",c.id);
 if(result.error){toast("Không cập nhật được mã: "+result.error.message);return;}toast(toggle?(c.active?"Đã tắt mã giảm giá.":"Đã bật mã giảm giá."):"Đã xóa mã giảm giá.");await loadAdminCoupons();
});

function renderAdminProducts(){
 const host=$("admin-products"); if(!host)return;
 host.innerHTML=adminProductsCache.length?'<table class="admin-table"><thead><tr><th>Ảnh</th><th>Sản phẩm</th><th>Danh mục</th><th>Giá</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>'+adminProductsCache.map(p=>'<tr><td>'+(p.image_url?'<img class="admin-product-thumb" src="'+escapeHtml(p.image_url)+'" alt="" loading="lazy">':'<span class="admin-product-thumb admin-product-thumb-empty">A</span>')+'</td><td><b>'+escapeHtml(p.name)+'</b><br><small>'+escapeHtml(p.description||"")+'</small></td><td>'+escapeHtml(p.category)+'</td><td>'+money(p.price)+'</td><td>'+(p.active?'<span class="admin-role">Đang bán</span>':'<span class="muted">Đã ẩn</span>')+'</td><td><button type="button" class="btn btn-outline" data-edit-product="'+p.id+'">Sửa</button><button type="button" class="btn btn-outline" data-toggle-product="'+p.id+'">'+(p.active?'Ẩn':'Hiện')+'</button><button type="button" class="btn btn-danger" data-delete-product="'+p.id+'">Xóa</button></td></tr>').join("")+'</tbody></table>':'<p class="muted admin-empty">Chưa có sản phẩm. Hãy thêm sản phẩm đầu tiên.</p>';
}
function resetAdminProductForm(){
 $("admin-product-form")?.reset(); $("admin-product-id").value=""; $("admin-product-image").value=""; $("admin-product-image-preview").textContent="Xem trước ảnh sản phẩm"; $("admin-product-active").checked=true; $("admin-product-form-title").textContent="Thêm sản phẩm mới"; $("admin-product-result").classList.add("hidden");
}
async function loadAccountStock(){
 const select=$("account-stock-product"),host=$("account-stock-summary");
 if(!select||!host||!supabase||currentRole!=="admin")return;
 const accounts=adminProductsCache.filter(p=>p.category==="account");
 select.innerHTML=accounts.length?accounts.map(p=>'<option value="'+p.id+'">'+escapeHtml(p.name)+'</option>').join(""):'<option value="">Chưa có sản phẩm Acc Roblox</option>';
 if(!accounts.length){host.innerHTML='<p class="muted">Hãy tạo sản phẩm thuộc danh mục Acc Roblox trước.</p>';return;}
 const {data,error}=await supabase.from("account_inventory").select("product_id,status");
 if(error){host.innerHTML='<p class="notice">Không tải được kho acc: '+escapeHtml(error.message)+'</p>';return;}
 const counts={};(data||[]).forEach(x=>{counts[x.product_id]=counts[x.product_id]||{available:0,sold:0};counts[x.product_id][x.status]=(counts[x.product_id][x.status]||0)+1;});
 host.innerHTML='<div class="stock-summary-grid">'+accounts.map(p=>'<div class="stock-summary-card"><b>'+escapeHtml(p.name)+'</b><span>Còn '+(counts[p.id]?.available||0)+' acc</span><small>Đã bán '+(counts[p.id]?.sold||0)+'</small></div>').join("")+'</div>';
}
async function loadAdminProducts(){
 const host=$("admin-products"); if(!host||!supabase||currentRole!=="admin")return;
 const {data,error}=await supabase.from("products").select("id,name,description,price,category,active,image_url,created_at").order("created_at",{ascending:false});
 if(error){host.innerHTML='<p class="notice">Không tải được sản phẩm: '+escapeHtml(error.message)+'</p>';return;}
 adminProductsCache=data||[];renderAdminProducts();await loadAccountStock();
}

const statusLabel={pending:"Chờ xử lý",processing:"Đang xử lý",completed:"Hoàn thành",cancelled:"Đã hủy",refunded:"Đã hoàn tiền"};
function adminStatusOptions(status,id){return '<select class="admin-status-select" data-order-status="'+id+'">'+Object.entries(statusLabel).map(([v,l])=>'<option value="'+v+'" '+(v===status?'selected':'')+'>'+l+'</option>').join("")+'</select>';}
function renderAdminOrders(){
 const term=($("admin-order-search")?.value||"").trim().toLowerCase();
 const statusFilter=$("admin-order-status-filter")?.value||"all";
 const rows=adminOrdersCache.filter(o=>(statusFilter==="all"||o.status===statusFilter)&&(o.product_name+" "+o.customer_email+" "+o.roblox_username+" "+o.id).toLowerCase().includes(term));
 const table=rows.length?'<table class="admin-table"><thead><tr><th>Mã đơn</th><th>Khách hàng</th><th>Sản phẩm</th><th>Loại</th><th>Giá trị</th><th>Trạng thái</th><th>Giao tài khoản</th><th>Ngày tạo</th></tr></thead><tbody>'+rows.map(o=>'<tr><td title="'+o.id+'">'+o.id.slice(0,8)+'</td><td>'+escapeHtml(o.customer_email||"—") +'</td><td>'+escapeHtml(o.product_name)+'</td><td>'+escapeHtml(o.category||"item")+'</td><td>'+money(o.amount)+'</td><td>'+adminStatusOptions(o.status,o.id)+'</td><td>'+(o.category==="account"?(o.delivered_username&&o.delivered_password?'<span class="admin-role">Đã giao tự động</span>':'<span class="muted">Chưa giao · kiểm tra kho acc</span>'):"—")+'</td><td>'+new Date(o.created_at).toLocaleString("vi-VN")+'</td></tr>').join("")+'</tbody></table>':'<p class="muted admin-empty">Chưa có đơn hàng.</p>';
 $("admin-all-orders").innerHTML=table;
 const robux=adminOrdersCache.filter(o=>o.category==="robux");
 $("admin-stat-total").textContent=adminOrdersCache.length;
 $("admin-stat-robux").textContent=robux.length;
 $("admin-stat-completed").textContent=adminOrdersCache.filter(o=>o.status==="completed").length;
 $("admin-stat-revenue").textContent=money(adminOrdersCache.filter(o=>o.status==="completed").reduce((s,o)=>s+Number(o.amount||0),0));
 $("admin-robux-orders").innerHTML=robux.length?'<table class="admin-table"><thead><tr><th>Khách</th><th>Gói Robux</th><th>Username</th><th>Giá trị</th><th>Trạng thái</th><th>Cập nhật</th></tr></thead><tbody>'+robux.map(o=>'<tr><td>'+escapeHtml(o.customer_email||"—")+'</td><td>'+escapeHtml(o.product_name)+'</td><td>'+escapeHtml(o.roblox_username||"—")+'</td><td>'+money(o.amount)+'</td><td>'+escapeHtml(statusLabel[o.status]||o.status)+'</td><td>'+adminStatusOptions(o.status,o.id)+'</td></tr>').join("")+'</tbody></table>':'<p class="muted admin-empty">Chưa có đơn Robux.</p>';
}
function renderAdminUsers(){
 const term=($("admin-user-search")?.value||"").trim().toLowerCase();
 const rows=adminUsersCache.filter(u=>(u.email+" "+(u.display_name||"")+" "+u.role).toLowerCase().includes(term));
 $("admin-stat-users").textContent=adminUsersCache.length;
 $("admin-users").innerHTML=rows.length?'<table class="admin-table"><thead><tr><th>Email</th><th>Tên hiển thị</th><th>Vai trò</th><th>Số dư ví</th><th>Ngày tạo</th><th>Thao tác</th></tr></thead><tbody>'+rows.map(u=>'<tr><td>'+escapeHtml(u.email||"—")+'</td><td>'+escapeHtml(u.display_name||"—")+'</td><td><span class="admin-role">'+escapeHtml(u.role)+'</span></td><td>'+money(u.wallet_balance)+'</td><td>'+new Date(u.created_at).toLocaleDateString("vi-VN")+'</td><td><button class="btn btn-outline admin-credit-user" data-credit-user="'+escapeHtml(u.email||"")+'">Cộng tiền</button> <button class="btn btn-danger" data-debit-user="'+escapeHtml(u.email||"")+'">Trừ tiền</button></td></tr>').join("")+'</tbody></table>':'<p class="muted admin-empty">Không tìm thấy tài khoản.</p>';
}
async function loadAdminDashboard(){
 if(!supabase||!currentUser||currentRole!=="admin")return;
 $("admin-all-orders").innerHTML='<p class="muted">Đang tải đơn hàng…</p>';
 $("admin-users").innerHTML='<p class="muted">Đang tải tài khoản…</p>';
 await loadAdminProducts();
 await loadAdminCoupons();
 const [usersRes,ordersRes,depositsRes]=await Promise.all([
  supabase.from("profiles").select("id,email,display_name,role,wallet_balance,created_at").order("created_at",{ascending:false}).limit(500),
  supabase.from("orders").select("id,user_id,product_name,amount,status,created_at,roblox_username,category,delivered_username,delivered_password,profiles(email)").order("created_at",{ascending:false}).limit(500),
  supabase.from("deposit_requests").select("id,user_id,deposit_code,amount,status,bank_reference,created_at,profiles(email)").order("created_at",{ascending:false}).limit(500)
 ]);
 if(usersRes.error){$("admin-users").innerHTML='<p class="notice">Không tải được danh sách tài khoản: '+escapeHtml(usersRes.error.message)+'</p>';}else{adminUsersCache=usersRes.data||[];renderAdminUsers();}
 if(ordersRes.error){$("admin-all-orders").innerHTML='<p class="notice">Không tải được đơn hàng: '+escapeHtml(ordersRes.error.message)+'</p>';$("admin-robux-orders").innerHTML='<p class="muted">Không tải được đơn Robux.</p>';adminOrdersCache=[];}else{adminOrdersCache=(ordersRes.data||[]).map(o=>({...o,customer_email:o.profiles?.email||""}));renderAdminOrders();}
 if(depositsRes.error){$("admin-deposits").innerHTML='<p class="notice">Không tải được yêu cầu nạp: '+escapeHtml(depositsRes.error.message)+'</p>';}else{renderAdminDeposits((depositsRes.data||[]).map(d=>({...d,customer_email:d.profiles?.email||""})));}
}
function renderAdminDeposits(rows){const host=$("admin-deposits");if(!host)return;const pending=rows.filter(d=>d.status==="pending");host.innerHTML=pending.length?'<table class="admin-table"><thead><tr><th>Mã nạp</th><th>Khách hàng</th><th>Số tiền</th><th>Ngày tạo</th><th>Mã giao dịch / ghi chú</th><th>Thao tác</th></tr></thead><tbody>'+pending.map(d=>'<tr><td><b>'+escapeHtml(d.deposit_code)+'</b></td><td>'+escapeHtml(d.customer_email||"—")+'</td><td>'+money(d.amount)+'</td><td>'+new Date(d.created_at).toLocaleString("vi-VN")+'</td><td><input class="admin-search" data-deposit-ref="'+d.id+'" placeholder="Mã GD ngân hàng (không bắt buộc)" value=""></td><td><button class="btn btn-primary" data-deposit-approve="'+d.id+'">Xác nhận đã nhận</button> <button class="btn btn-outline" data-deposit-reject="'+d.id+'">Từ chối</button></td></tr>').join("")+'</tbody></table>':'<p class="muted admin-empty">Không có yêu cầu nạp QR đang chờ duyệt.</p>';}
$("admin-deposits")?.addEventListener("click",async e=>{const approve=e.target.closest("[data-deposit-approve]"),reject=e.target.closest("[data-deposit-reject]");if(!approve&&!reject)return;if(currentRole!=="admin")return toast("Không có quyền quản trị.");const id=(approve||reject).dataset.depositApprove||(approve||reject).dataset.depositReject;const ref=$("admin-deposits").querySelector('[data-deposit-ref="'+id+'"]')?.value.trim()||"";if(approve&&!confirm("Xác nhận đã nhận "+id+" và cộng đúng số tiền yêu cầu vào ví khách?"))return;if(reject&&!confirm("Từ chối yêu cầu nạp tiền này?"))return;const {data,error}=await supabase.rpc("admin_review_deposit",{p_deposit_id:id,p_approve:!!approve,p_bank_reference:ref||null});if(error){toast("Không xử lý được: "+error.message);return;}toast(data|| (approve?"Đã xác nhận và cộng tiền vào ví.":"Đã từ chối yêu cầu nạp."));await Promise.all([loadAdminDashboard(),loadDepositHistory()]);});

function updateAdminImagePreview(){const host=$("admin-product-image-preview"),url=$("admin-product-image")?.value.trim();if(!host)return;host.innerHTML=url?'<img src="'+escapeHtml(url)+'" alt="Xem trước ảnh">':'Xem trước ảnh sản phẩm';}
$("admin-product-image")?.addEventListener("input",updateAdminImagePreview);
$("admin-product-form")?.addEventListener("submit",async e=>{
 e.preventDefault(); if(currentRole!=="admin")return notice("admin-product-result","Không có quyền quản trị.");
 const id=$("admin-product-id").value||null;
 const payload={name:$("admin-product-name").value.trim(),description:$("admin-product-description").value.trim(),category:$("admin-product-category").value,price:Number($("admin-product-price").value),image_url:$("admin-product-image").value.trim()||null,active:$("admin-product-active").checked};
 if(!payload.name||!Number.isSafeInteger(payload.price)||payload.price<1||payload.price>50000000)return notice("admin-product-result","Tên hoặc giá sản phẩm không hợp lệ.");
 const request=id?supabase.from("products").update(payload).eq("id",id):supabase.from("products").insert(payload);
 const {error}=await request;
 if(error)return notice("admin-product-result","Không lưu được sản phẩm: "+error.message);
 notice("admin-product-result",id?"Đã cập nhật sản phẩm.":"Đã thêm sản phẩm mới.");
 resetAdminProductForm(); await Promise.all([loadAdminProducts(),loadProducts()]);
});
$("account-listing-form")?.addEventListener("submit",async e=>{
 e.preventDefault();if(currentRole!=="admin")return notice("account-listing-result","Không có quyền quản trị.");
 const name=$("listing-name").value.trim(),price=Number($("listing-price").value),username=$("listing-username").value.trim(),password=$("listing-password").value;
 if(!name||!Number.isSafeInteger(price)||price<1||price>50000000||username.length<3||username.length>32||!password)return notice("account-listing-result","Vui lòng kiểm tra tên, giá, username và mật khẩu.");
 const submit=e.currentTarget.querySelector('button[type="submit"]');submit.disabled=true;submit.textContent="Đang đăng acc...";
 try{
  const {data:product,error:productError}=await supabase.from("products").insert({name,description:$("listing-description").value.trim(),category:"account",price,image_url:$("listing-image").value.trim()||null,active:true}).select("id").single();
  if(productError)throw productError;
  const {error:stockError}=await supabase.from("account_inventory").insert({product_id:product.id,username,password,status:"available"});
  if(stockError){await supabase.from("products").update({active:false}).eq("id",product.id);throw stockError;}
  notice("account-listing-result","Đã đăng acc lên shop. Khi khách mua, hệ thống tự giao tài khoản này.");
  e.currentTarget.reset();await Promise.all([loadAdminProducts(),loadProducts()]);
 }catch(err){notice("account-listing-result","Không đăng được acc: "+(err.message||String(err)));}
 finally{submit.disabled=false;submit.textContent="Đăng acc lên shop";}
});
$("account-stock-form")?.addEventListener("submit",async e=>{
 e.preventDefault();if(currentRole!=="admin")return notice("account-stock-result","Không có quyền quản trị.");
 const productId=$("account-stock-product").value;
 const lines=$("account-stock-lines").value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(!productId)return notice("account-stock-result","Chọn sản phẩm Acc Roblox.");
 const rows=[];
 for(let i=0;i<lines.length;i++){const parts=lines[i].split("|");if(parts.length!==2||!parts[0].trim()||!parts[1])return notice("account-stock-result","Dòng "+(i+1)+" phải có dạng username|password.");rows.push({product_id:productId,username:parts[0].trim(),password:parts[1],status:"available"});}
 if(!rows.length)return notice("account-stock-result","Nhập ít nhất một tài khoản.");
 if(rows.length>200)return notice("account-stock-result","Mỗi lần chỉ thêm tối đa 200 tài khoản.");
 const {error}=await supabase.from("account_inventory").insert(rows);
 if(error)return notice("account-stock-result","Không thêm được kho acc: "+error.message);
 notice("account-stock-result","Đã thêm "+rows.length+" tài khoản vào kho.");$("account-stock-lines").value="";await loadAccountStock();
});
$("admin-product-cancel")?.addEventListener("click",resetAdminProductForm);
$("admin-products")?.addEventListener("click",async e=>{
 const edit=e.target.closest("[data-edit-product]"),toggle=e.target.closest("[data-toggle-product]"),del=e.target.closest("[data-delete-product]");
 if(edit){const p=adminProductsCache.find(x=>x.id===edit.dataset.editProduct);if(!p)return;$("admin-product-id").value=p.id;$("admin-product-name").value=p.name;$("admin-product-description").value=p.description||"";$("admin-product-image").value=p.image_url||"";updateAdminImagePreview();$("admin-product-category").value=p.category;$("admin-product-price").value=p.price;$("admin-product-active").checked=!!p.active;$("admin-product-form-title").textContent="Chỉnh sửa sản phẩm";$("admin-product-name").focus();return;}
 if(toggle){const p=adminProductsCache.find(x=>x.id===toggle.dataset.toggleProduct);if(!p)return;const {error}=await supabase.from("products").update({active:!p.active}).eq("id",p.id);if(error){toast("Không đổi được trạng thái: "+error.message);return;}toast(p.active?"Đã ẩn sản phẩm.":"Đã hiển thị sản phẩm.");await Promise.all([loadAdminProducts(),loadProducts()]);return;}
 if(del){const p=adminProductsCache.find(x=>x.id===del.dataset.deleteProduct);if(!p||!confirm('Xóa sản phẩm "'+p.name+'"?'))return;
  const {count,error:countError}=await supabase.from("orders").select("id",{count:"exact",head:true}).eq("product_id",p.id);
  if(countError){toast("Không kiểm tra được lịch sử đơn: "+countError.message);return;}
  const result=count>0?await supabase.from("products").update({active:false}).eq("id",p.id):await supabase.from("products").delete().eq("id",p.id);
  if(result.error){toast("Không xóa được sản phẩm: "+result.error.message);return;}
  toast(count>0?"Sản phẩm đã có đơn hàng nên được ẩn để giữ lịch sử.":"Đã xóa sản phẩm.");await Promise.all([loadAdminProducts(),loadProducts()]);
 }
});
$("admin-refresh")?.addEventListener("click",loadAdminDashboard);
$("admin-user-search")?.addEventListener("input",renderAdminUsers);
$("admin-order-search")?.addEventListener("input",renderAdminOrders);
$("admin-order-status-filter")?.addEventListener("change",renderAdminOrders);
function exportAdminCsv(filename,headers,rows){
 const safe=value=>{let s=String(value??"");if("=+-@".includes(s[0])||s[0]==="\t"||s[0]==="\r")s="’"+s;return '"' + s.replace(/"/g,'""') + '"';};
 const csv="\uFEFF"+[headers,...rows].map(row=>row.map(safe).join(",")).join("\r\n");
 const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8;"}));
 const link=document.createElement("a");link.href=url;link.download=filename;document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
}
$("admin-export-orders")?.addEventListener("click",()=>{if(currentRole!=="admin")return toast("Không có quyền quản trị.");const rows=adminOrdersCache.map(o=>[o.id,o.customer_email,o.product_name,o.category,o.amount,statusLabel[o.status]||o.status,o.roblox_username||"",new Date(o.created_at).toLocaleString("vi-VN")]);exportAdminCsv("anbui-don-hang.csv",["Mã đơn","Email khách","Sản phẩm","Danh mục","Số tiền","Trạng thái","Roblox username","Ngày tạo"],rows);toast("Đã xuất danh sách đơn hàng CSV.");});
$("admin-export-users")?.addEventListener("click",()=>{if(currentRole!=="admin")return toast("Không có quyền quản trị.");const rows=adminUsersCache.map(u=>[u.email,u.display_name,u.role,u.wallet_balance,new Date(u.created_at).toLocaleString("vi-VN")]);exportAdminCsv("anbui-thanh-vien.csv",["Email","Tên hiển thị","Vai trò","Số dư ví","Ngày tạo"],rows);toast("Đã xuất danh sách thành viên CSV.");});
$("admin-users")?.addEventListener("click",e=>{const credit=e.target.closest("[data-credit-user]"),debit=e.target.closest("[data-debit-user]");if(credit){$("admin-credit-email").value=credit.dataset.creditUser;$("admin-credit-amount").focus();}if(debit){$("admin-debit-email").value=debit.dataset.debitUser;$("admin-debit-amount").focus();}});
$("admin-manual-order-form")?.addEventListener("submit",async e=>{
 e.preventDefault();if(currentRole!=="admin")return notice("admin-order-result","Không có quyền quản trị.");
 const {data,error}=await supabase.rpc("admin_create_order",{p_email:$("admin-order-email").value.trim(),p_product_name:$("admin-order-product").value.trim(),p_category:$("admin-order-category").value,p_amount:Number($("admin-order-amount").value),p_roblox_username:$("admin-order-username").value.trim()||"Chưa cung cấp",p_note:$("admin-order-note").value.trim()});
 if(error)return notice("admin-order-result",error.message);
 notice("admin-order-result","Đã tạo đơn thành công (không trừ tiền ví). Mã đơn: "+data);
 e.currentTarget.reset();await loadAdminDashboard();
});
$("admin-all-orders")?.addEventListener("submit",async e=>{const form=e.target.closest("[data-deliver-order]");if(!form)return;e.preventDefault();if(currentRole!=="admin")return toast("Không có quyền quản trị.");const fd=new FormData(form);const username=String(fd.get("username")||"").trim(),password=String(fd.get("password")||"");if(!username||!password)return toast("Nhập đủ tài khoản và mật khẩu.");if(!confirm("Gửi thông tin tài khoản này cho khách hàng và đánh dấu đơn hoàn thành?"))return;const {data,error}=await supabase.rpc("admin_deliver_account",{p_order_id:form.dataset.deliverOrder,p_username:username,p_password:password});if(error){toast("Không giao được tài khoản: "+error.message);return;}toast(data||"Đã gửi thông tin tài khoản cho khách.");await Promise.all([loadAdminDashboard(),loadOrders()]);});
document.addEventListener("click",e=>{const b=e.target.closest("[data-copy-account]");if(!b)return;navigator.clipboard?.writeText(b.dataset.copyAccount).then(()=>toast("Đã sao chép thông tin.")).catch(()=>toast("Không thể sao chép tự động."));});
$("admin-all-orders")?.addEventListener("change",async e=>{
 const sel=e.target.closest("[data-order-status]");if(!sel)return;
 const {error}=await supabase.rpc("admin_update_order_status",{p_order_id:sel.dataset.orderStatus,p_status:sel.value});
 if(error){toast(error.message);await loadAdminDashboard();return;}
 toast("Đã cập nhật trạng thái đơn.");await loadAdminDashboard();
});
$("admin-robux-orders")?.addEventListener("change",async e=>{
 const sel=e.target.closest("[data-order-status]");if(!sel)return;
 const {error}=await supabase.rpc("admin_update_order_status",{p_order_id:sel.dataset.orderStatus,p_status:sel.value});
 if(error){toast("Không cập nhật được trạng thái Robux: "+error.message);await loadAdminDashboard();return;}
 toast("Đã cập nhật trạng thái đơn Robux.");await loadAdminDashboard();
});

function routePages(){
 const id=(location.hash||"#home").slice(1);
 const page=["home","deposit","account","orders",...(currentRole==="admin"?["admin"]:[])].includes(id)?id:"home";
 document.querySelector(".home-page")?.classList.toggle("active",page==="home");
 document.querySelectorAll(".page-section").forEach(x=>x.classList.toggle("active",x.id===page));
 document.querySelectorAll(".main-nav a").forEach(x=>x.classList.toggle("active",x.getAttribute("href")==="#"+page));
}
window.addEventListener("hashchange",routePages);routePages();
document.addEventListener("click",e=>{const b=e.target.closest("[data-amount]");if(b)document.getElementById("deposit-amount").value=b.dataset.amount;});

$("admin-credit-form").addEventListener("submit",async e=>{e.preventDefault();if(currentRole!=="admin")return notice("admin-credit-result","Không có quyền quản trị.");const {data,error}=await supabase.rpc("admin_credit_wallet",{p_email:$("admin-credit-email").value.trim(),p_amount:Number($("admin-credit-amount").value),p_note:$("admin-credit-note").value.trim()});if(error)return notice("admin-credit-result",error.message);notice("admin-credit-result",data||"Đã cộng tiền.");await loadAdminDashboard();});
$("admin-debit-form").addEventListener("submit",async e=>{e.preventDefault();if(currentRole!=="admin")return notice("admin-debit-result","Không có quyền quản trị.");const email=$("admin-debit-email").value.trim(),amount=Number($("admin-debit-amount").value),note=$("admin-debit-note").value.trim();if(!confirm("Xác nhận trừ "+money(amount)+" khỏi ví "+email+"?"))return;const {data,error}=await supabase.rpc("admin_debit_wallet",{p_email:email,p_amount:amount,p_note:note});if(error)return notice("admin-debit-result",error.message);notice("admin-debit-result",data||"Đã trừ tiền.");e.currentTarget.reset();await loadAdminDashboard();});
$("admin-seller-form").addEventListener("submit",async e=>{e.preventDefault();if(currentRole!=="admin")return notice("admin-seller-result","Không có quyền quản trị.");const {data,error}=await supabase.rpc("admin_set_seller",{p_email:$("admin-seller-email").value.trim()});if(error)return notice("admin-seller-result",error.message);notice("admin-seller-result",data||"Đã cấp quyền seller.");});


// TSR card top-up: card PIN/serial are sent directly to the Edge Function and never saved in browser storage.
$("tsr-card-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) { openAuth(); return; }
  const form = e.currentTarget;
  const submit = form.querySelector('button[type="submit"]');
  const payload = {
    telco: $("tsr-telco").value,
    amount: Number($("tsr-amount").value),
    code: $("tsr-code").value.trim(),
    serial: $("tsr-serial").value.trim()
  };
  submit.disabled = true;
  submit.textContent = "Đang gửi thẻ…";
  $("tsr-result").classList.add("hidden");
  try {
    const { data, error } = await supabase.functions.invoke("tsr-submit", { body: payload });
    if (error) throw error;
    if (!data) throw new Error("Máy chủ chưa trả kết quả.");
    notice("tsr-result", data.message || (data.status === "success" ? "Nạp thẻ thành công." : "Đã nhận yêu cầu."));
    $("tsr-code").value = "";
    $("tsr-serial").value = "";
    if (data.status === "success" && data.credited) await loadWallet();
  } catch (err) {
    notice("tsr-result", err.message || "Không gửi được thẻ. Kiểm tra kết nối rồi thử lại.");
  } finally {
    submit.disabled = false;
    submit.textContent = "Gửi thẻ để xác minh";
  }
});

// Deposit method tabs and safe copy actions.
document.querySelectorAll("[data-deposit-tab]").forEach(tab=>tab.addEventListener("click",()=>{
  const selected=tab.dataset.depositTab;
  document.querySelectorAll("[data-deposit-tab]").forEach(item=>{const active=item===tab;item.classList.toggle("active",active);item.setAttribute("aria-selected",String(active));});
  document.querySelectorAll("[data-deposit-panel]").forEach(panel=>{const active=panel.dataset.depositPanel===selected;panel.classList.toggle("active",active);panel.hidden=!active;});
}));
document.addEventListener("click",async e=>{
 const copy=e.target.closest("[data-copy-text]");if(copy){const value=copy.dataset.copyText;try{await navigator.clipboard.writeText(value);toast("Đã sao chép số tài khoản.");}catch{toast("Trình duyệt không cho phép sao chép. Vui lòng sao chép thủ công.");}}
});


// ANBUI scroll reveals and page transition polish (respects reduced-motion settings).
(function initAnbuiMotion(){
  const reduce=window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if(reduce)return;
  const revealTargets=".stats,.callout,.product,.panel,.gamepass-category-intro,.service-category-intro,.service-guides";
  const reveal=()=>{
    const nodes=document.querySelectorAll(revealTargets);
    if(!("IntersectionObserver" in window)){nodes.forEach(n=>n.classList.add("is-visible"));return;}
    const observer=new IntersectionObserver(entries=>{
      entries.forEach(entry=>{
        if(entry.isIntersecting){entry.target.classList.add("is-visible");observer.unobserve(entry.target);}
      });
    },{threshold:.12,rootMargin:"0px 0px -35px 0px"});
    nodes.forEach((node,index)=>{
      if(node.dataset.motionReady)return;
      node.dataset.motionReady="1";
      node.classList.add("reveal-on-scroll");
      node.style.transitionDelay=(index%4)*65+"ms";
      observer.observe(node);
    });
  };
  reveal();
  const originalRoutePages=window.routePages;
  document.addEventListener("click",()=>requestAnimationFrame(reveal),{passive:true});
  window.addEventListener("hashchange",()=>requestAnimationFrame(reveal));
  const mutation=new MutationObserver(()=>reveal());
  mutation.observe(document.body,{childList:true,subtree:true});
})();

// Product details and device-local favorites
const savedKey="anbui-favorites-v1";
let savedProducts=new Set();try{savedProducts=new Set(JSON.parse(localStorage.getItem(savedKey)||"[]"));}catch{}
const detailDialog=document.createElement("dialog");detailDialog.className="product-detail-dialog";document.body.append(detailDialog);
function openProductDetail(id){const p=products.find(x=>String(x.id)===String(id));if(!p)return;detailDialog.innerHTML='<button type="button" class="detail-close" aria-label="Đóng">×</button><span class="eyebrow">CHI TIẾT SẢN PHẨM</span><h2>'+escapeHtml(p.name)+'</h2><p>'+escapeHtml(p.description||"Liên hệ hỗ trợ nếu cần thêm thông tin.")+'</p><p class="price">'+money(p.price)+'</p><div class="detail-actions"><button class="btn btn-primary" type="button" data-detail-buy="'+escapeHtml(p.id)+'">Đặt mua</button><button class="btn btn-outline" type="button" data-favorite="'+escapeHtml(p.id)+'">'+(savedProducts.has(String(p.id))?"Bỏ yêu thích":"♡ Yêu thích")+'</button></div>';detailDialog.showModal();}
document.addEventListener("click",e=>{const b=e.target.closest("[data-detail]");if(b){openProductDetail(b.dataset.detail);return;}if(e.target.closest(".detail-close"))detailDialog.close();const fav=e.target.closest("[data-favorite]");if(fav){const id=fav.dataset.favorite;savedProducts.has(id)?savedProducts.delete(id):savedProducts.add(id);try{localStorage.setItem(savedKey,JSON.stringify([...savedProducts]));}catch{}fav.textContent=savedProducts.has(id)?"Bỏ yêu thích":"♡ Yêu thích";}const buy=e.target.closest("[data-detail-buy]");if(buy){detailDialog.close();const original=[...document.querySelectorAll("[data-buy]")].find(x=>x.dataset.buy===buy.dataset.detailBuy);original?.click();}});

function refreshSearchSuggestions(){const list=document.getElementById("shop-search-suggestions");if(!list)return;const names=[...new Set(["Blox Fruits","Steal a Brainrot","Roblox","Grow a Garden",...products.map(p=>p.name)])];list.replaceChildren(...names.map(name=>{const option=document.createElement("option");option.value=name;return option;}));}
