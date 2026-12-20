import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const $ = (id) => document.getElementById(id);
const configured = SUPABASE_URL.startsWith("https://") && !SUPABASE_URL.includes("YOUR-PROJECT") && !SUPABASE_ANON_KEY.includes("YOUR_");
const supabase = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
let currentUser = null, products = [], authMode = "signin", selectedFilter = "all", searchTerm = "", currentRole = "customer", passwordRecoveryMode = false;

const money = (n) => new Intl.NumberFormat("vi-VN").format(n) + "đ";
const toast = (message) => { $("toast").textContent = message; $("toast").classList.remove("hidden"); setTimeout(()=>$("toast").classList.add("hidden"),3500); };
const notice = (id, message) => { $(id).textContent = message; $(id).classList.remove("hidden"); };
const showModal = (id) => $(id).classList.remove("hidden");
const hideModal = (id) => $(id).classList.add("hidden");

async function setSession(user) {
  currentUser = user;
  $("open-auth").classList.toggle("hidden", !!user);
  $("sign-out").classList.toggle("hidden", !user);
  $("wallet-label").textContent = user ? "Đang tải ví…" : "Ví: —";
  if (user) { renderProfile(user); loadWallet(); loadOrders(); await loadRole(); }
  else { currentRole="customer"; $("admin-nav").classList.add("hidden"); $("wallet-label").textContent = "Ví: —"; $("orders-list").innerHTML = '<p class="muted">Đăng nhập để xem đơn hàng.</p>'; $("profile-name").textContent="Chưa đăng nhập"; $("profile-email").textContent="Đăng nhập để xem thông tin."; $("account-balance").textContent="—"; }
}
async function loadRole(){ if(!supabase||!currentUser)return; const {data,error}=await supabase.from("profiles").select("role").eq("id",currentUser.id).single(); currentRole=error?"customer":data.role; $("admin-nav").classList.toggle("hidden",currentRole!=="admin"); if(location.hash==="#admin"&&currentRole!=="admin")location.hash="#home"; }
function renderProfile(user) { const m=user.user_metadata||{}; $("profile-name").textContent=m.full_name||m.name||user.email?.split("@")[0]||"Thành viên"; $("profile-email").textContent=user.email||""; $("profile-avatar").src=m.avatar_url||m.picture||"https://www.gravatar.com/avatar/?d=mp"; }
async function loadWallet() {
  if (!supabase || !currentUser) return;
  const { data, error } = await supabase.from("profiles").select("wallet_balance").eq("id", currentUser.id).single();
  $("wallet-label").textContent = error ? "Ví: lỗi tải" : "Ví: " + money(data.wallet_balance); $("account-balance").textContent=error?"Lỗi tải":money(data.wallet_balance);
}
async function loadProducts() {
  if (!supabase) { $("product-grid").innerHTML = '<div class="empty">Website đã có giao diện. Hãy cấu hình Supabase trong config.js và chạy supabase/schema.sql để tải sản phẩm.</div>'; return; }
  const { data, error } = await supabase.from("products").select("id,name,description,price,category,active").eq("active",true).order("created_at",{ascending:false});
  if (error) { $("product-grid").innerHTML = '<div class="empty">Không tải được sản phẩm. Kiểm tra schema và quyền truy cập Supabase.</div>'; return; }
  products = data || []; renderProducts();
}
function renderProducts() {
  const list = products.filter(p => (selectedFilter === "all" || p.category === selectedFilter) && (p.name + " " + (p.description || "")).toLowerCase().includes(searchTerm));
  $("product-grid").innerHTML = list.length ? list.map(p => {
    const icon = p.category === "robux" ? "R$" : p.category === "service" ? "⚡" : "✦";
    const tag = p.category === "robux" ? "ROBUX" : p.category === "service" ? "CÀY THUÊ" : "SẢN PHẨM";
    return '<article class="product"><div class="product-top"><div class="product-icon">'+icon+'</div><span class="pill">'+tag+'</span></div><h3>'+escapeHtml(p.name)+'</h3><p>'+escapeHtml(p.description || "Sản phẩm tại ANBUI STORE.")+'</p><div class="product-bottom"><span class="price">'+money(p.price)+'</span><button class="btn btn-primary buy-btn" data-buy="'+p.id+'">Đặt mua</button></div></article>';
  }).join("") : '<div class="empty">Chưa có sản phẩm trong danh mục này.</div>';
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
async function loadOrders() {
  if (!supabase || !currentUser) return;
  const { data, error } = await supabase.from("orders").select("id,product_name,amount,status,created_at").order("created_at",{ascending:false}).limit(10);
  if (error) { $("orders-list").innerHTML = '<p class="muted">Không tải được đơn hàng.</p>'; return; }
  $("orders-list").innerHTML = data.length ? data.map(o=>'<div class="order-row"><span>'+escapeHtml(o.product_name)+' · '+new Date(o.created_at).toLocaleDateString("vi-VN")+'</span><span>'+money(o.amount)+' · '+escapeHtml(o.status)+'</span></div>').join("") : '<p class="muted">Bạn chưa có đơn hàng nào.</p>';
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
// Password recovery and signed-in password change. Passwords are handled only by Supabase Auth.
$("forgot-password").addEventListener("click", async () => {
  if (!supabase) return notice("auth-message", "Website chưa được cấu hình Supabase.");
  const email = $("auth-email").value.trim().toLowerCase();
  if (!email) return notice("auth-message", "Nhập email trước rồi bấm Quên mật khẩu.");
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  if (error) return notice("auth-message", error.message);
  notice("auth-message", "Đã gửi liên kết đặt lại mật khẩu. Hãy kiểm tra hộp thư và thư mục Spam.");
});
$("password-change-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!supabase || !currentUser) return notice("password-change-result", "Bạn cần đăng nhập trước.");
  const password = $("new-password").value;
  if (password.length < 8) return notice("password-change-result", "Mật khẩu mới cần ít nhất 8 ký tự.");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return notice("password-change-result", error.message);
  $("new-password").value = "";
  notice("password-change-result", "Đổi mật khẩu thành công.");
});
$("password-reset-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!supabase) return notice("password-reset-result", "Website chưa được cấu hình Supabase.");
  const password = $("reset-new-password").value;
  if (password.length < 8) return notice("password-reset-result", "Mật khẩu mới cần ít nhất 8 ký tự.");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return notice("password-reset-result", error.message);
  $("reset-new-password").value = "";
  passwordRecoveryMode = false;
  hideModal("password-reset-modal");
  toast("Đặt lại mật khẩu thành công. Bạn có thể đăng nhập.");
});
$("google-auth").addEventListener("click",async()=>{if(!supabase)return notice("auth-message","Chưa cấu hình Supabase.");const {error}=await supabase.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.origin+location.pathname}});if(error)notice("auth-message",error.message);});
$("deposit-form").addEventListener("submit",async e=>{
  e.preventDefault();if(!currentUser){openAuth();return;}
  const amount=Number($("deposit-amount").value);if(!Number.isSafeInteger(amount)||amount<10000)return notice("deposit-result","Số tiền nạp tối thiểu là 10.000đ.");
  const {data,error}=await supabase.rpc("create_deposit_request",{p_amount:amount});
  if(error)return notice("deposit-result",error.message);
  const d=Array.isArray(data)?data[0]:data;
  notice("deposit-result","Đã tạo yêu cầu nạp "+money(amount)+". Mã chuyển khoản: "+d.deposit_code); $("payment-instructions").innerHTML="<b>Số tiền:</b> "+money(amount)+"<br><b>Nội dung chuyển khoản:</b> "+escapeHtml(d.deposit_code)+"<br><small>Chỉ cộng tiền sau khi webhook ngân hàng xác minh.</small>";
});
const productSearch = $("product-search");
if (productSearch) productSearch.addEventListener("input", () => { searchTerm = productSearch.value.trim().toLowerCase(); renderProducts(); });
document.addEventListener("click",e=>{
  const close=e.target.closest("[data-close]");if(close){hideModal("auth-modal");hideModal("order-modal");}
  const filter=e.target.closest("[data-filter]");if(filter){selectedFilter=filter.dataset.filter;document.querySelectorAll(".filter").forEach(b=>b.classList.toggle("active",b===filter));renderProducts();}
  const jump=e.target.closest("[data-jump-filter]");if(jump){selectedFilter=jump.dataset.jumpFilter;document.querySelectorAll(".filter").forEach(b=>b.classList.toggle("active",b.dataset.filter===selectedFilter));renderProducts();}
  const buy=e.target.closest("[data-buy]");if(buy){const p=products.find(x=>x.id===buy.dataset.buy);if(!p)return;$("order-product-id").value=p.id;$("order-title").textContent=p.name;$("order-price").textContent="Thanh toán: "+money(p.price);$("order-note-label").classList.toggle("hidden",p.category!=="service");showModal("order-modal");}
});
$("order-form").addEventListener("submit",async e=>{
  e.preventDefault();if(!currentUser){hideModal("order-modal");openAuth();return;}
  const {data,error}=await supabase.rpc("place_order",{p_product_id:$("order-product-id").value,p_roblox_username:$("roblox-username").value.trim(),p_note:$("order-note").value.trim()});
  if(error)return notice("order-message",error.message);
  notice("order-message","Đặt hàng thành công! Mã đơn: "+data);await loadWallet();await loadOrders();
});
$("year").textContent=new Date().getFullYear();
document.querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",()=>{hideModal("auth-modal");hideModal("order-modal");}));
if(supabase){
  supabase.auth.onAuthStateChange((event,session)=>{
    setTimeout(()=>{ void setSession(session?.user||null); },0);
    if (event === "PASSWORD_RECOVERY") { passwordRecoveryMode = true; showModal("password-reset-modal"); }
  });
  supabase.auth.getSession().then(({data})=>setSession(data.session?.user||null));
}
loadProducts();

function routePages(){
 const id=(location.hash||"#home").slice(1);
 const page=["home","deposit","account","orders",...(currentRole==="admin"?["admin"]:[])].includes(id)?id:"home";
 document.querySelector(".home-page")?.classList.toggle("active",page==="home");
 document.querySelectorAll(".page-section").forEach(x=>x.classList.toggle("active",x.id===page));
 document.querySelectorAll(".main-nav a").forEach(x=>x.classList.toggle("active",x.getAttribute("href")==="#"+page));
}
window.addEventListener("hashchange",routePages);routePages();
document.addEventListener("click",e=>{const b=e.target.closest("[data-amount]");if(b)document.getElementById("deposit-amount").value=b.dataset.amount;});

$("admin-credit-form").addEventListener("submit",async e=>{e.preventDefault();if(currentRole!=="admin")return notice("admin-credit-result","Không có quyền quản trị.");const {data,error}=await supabase.rpc("admin_credit_wallet",{p_email:$("admin-credit-email").value.trim(),p_amount:Number($("admin-credit-amount").value),p_note:$("admin-credit-note").value.trim()});if(error)return notice("admin-credit-result",error.message);notice("admin-credit-result",data||"Đã cộng tiền.");});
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
