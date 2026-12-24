import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const $ = (id) => document.getElementById(id);
const configured = SUPABASE_URL.startsWith("https://") && !SUPABASE_URL.includes("YOUR-PROJECT") && !SUPABASE_ANON_KEY.includes("YOUR_");
const supabase = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
let currentUser = null, products = [], authMode = "signin", selectedFilter = (()=>{try{return sessionStorage.getItem("anbui-filter")||"all"}catch{return "all"}})(), selectedGame = (()=>{try{return sessionStorage.getItem("anbui-game")||"all"}catch{return "all"}})(), searchTerm = "", currentRole = "customer";
const cartStorageKey="anbui-cart-v1";let cartItems=[];try{cartItems=JSON.parse(localStorage.getItem(cartStorageKey)||"[]").filter(x=>x&&typeof x.id==="string"&&Number.isInteger(x.quantity)&&x.quantity>0);}catch{}let adminLowStockProducts=[],storeMaintenanceMode=false,storeHeroDescription="Mua Robux, tài khoản và Gamepass Blox Fruits tại một nơi. Nạp ví, đặt hàng và theo dõi trạng thái đơn ngay trên ANBUI.",storeMaintenanceMessage="ANBUI đang bảo trì. Vui lòng quay lại sau hoặc liên hệ fanpage hỗ trợ.",storeAnnouncement="Theo dõi trạng thái đơn hàng trong tài khoản ANBUI.";
let currentOrderBasePrice=0, appliedCouponCode="";

const money = (n) => new Intl.NumberFormat("vi-VN").format(n) + "đ";
const toast = (message) => { $("toast").textContent = message; $("toast").classList.remove("hidden"); setTimeout(()=>$("toast").classList.add("hidden"),3500); };
const notice = (id, message) => { $(id).textContent = message; $(id).classList.remove("hidden"); };
const showModal = (id) => $(id).classList.remove("hidden");
const hideModal = (id) => $(id).classList.add("hidden");

async function setSession(user) {
  currentUser = user;
  $("open-auth").classList.toggle("hidden", !!user);
  $("account-menu-toggle").classList.remove("hidden");
  $("sign-out").classList.toggle("hidden", !user);
  $("wallet-label").textContent = user ? "Đang tải ví…" : "Tài khoản";
  if(!user){$("account-menu").classList.add("hidden");$("account-menu-toggle").setAttribute("aria-expanded","false");}
  if (user) { renderProfile(user); loadWallet(); loadOrders(); loadDepositHistory(); await loadRole(); await loadMySupportTickets(); if(currentRole==="admin") await loadAdminDashboard(); }
  else { currentRole="customer"; $("admin-nav").classList.add("hidden"); $("wallet-label").textContent = "Tài khoản"; $("menu-name").textContent="Khách"; $("menu-user-id").textContent="Đăng nhập để xem ID"; $("menu-email").textContent=""; $("menu-balance").textContent="Đăng nhập để xem số dư"; $("menu-avatar").src="https://www.gravatar.com/avatar/?d=mp"; $("orders-list").innerHTML = '<p class="muted">Đăng nhập để xem đơn hàng.</p>'; $("deposit-history").innerHTML = '<p class="muted">Đăng nhập để xem lịch sử nạp.</p>'; $("profile-name").textContent="Chưa đăng nhập"; $("profile-email").textContent="Đăng nhập để xem thông tin."; $("account-balance").textContent="—"; $("profile-avatar").src="https://www.gravatar.com/avatar/?d=mp"; $("avatar-file").value=""; }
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
async function loadStoreSettings(){
 if(!supabase)return;
 const {data,error}=await supabase.from("store_settings").select("hero_description,maintenance_mode,maintenance_message,announcement").eq("id",true).maybeSingle();
 if(error||!data)return;
 storeHeroDescription=data.hero_description||storeHeroDescription;storeMaintenanceMode=!!data.maintenance_mode;storeMaintenanceMessage=data.maintenance_message||storeMaintenanceMessage;storeAnnouncement=data.announcement||storeAnnouncement;
 $("hero-description").textContent=storeHeroDescription;$("maintenance-message").textContent=storeMaintenanceMessage;$("maintenance-banner").classList.toggle("hidden",!storeMaintenanceMode);$("store-hero-description").value=storeHeroDescription;$("store-maintenance-mode").checked=storeMaintenanceMode;$("store-maintenance-message").value=storeMaintenanceMessage;$("store-announcement").value=storeAnnouncement;
 const announcement=$("announcement-bar")?.querySelector("span");if(announcement)announcement.textContent=storeAnnouncement;document.body.classList.toggle("maintenance-mode",storeMaintenanceMode);renderProducts();renderCart();
}
async function loadProducts(){
 if(!supabase){$("product-grid").innerHTML='<div class="empty">Cửa hàng chưa kết nối Supabase.</div>';renderCart();return;}
 let {data,error}=await supabase.from("products").select("id,name,description,price,category,active,image_url,game,rarity,item_type,created_at").eq("active",true).order("created_at",{ascending:false});
 if(error&&/game|column/i.test(error.message||"")){const f=await supabase.from("products").select("id,name,description,price,category,active,image_url,created_at").eq("active",true).order("created_at",{ascending:false});data=f.data?.map(p=>({...p,game:p.category==="item"||p.category==="service"?"Blox Fruits":"Roblox",rarity:"common",item_type:""}));error=f.error;}
 if(error){$("product-grid").innerHTML='<div class="empty">Không tải được sản phẩm. Kiểm tra Supabase.</div>';return;}
 let stock=new Map();const stockRes=await supabase.rpc("get_public_account_stock");if(!stockRes.error)stock=new Map((stockRes.data||[]).map(x=>[x.product_id,Number(x.available_count)]));
 products=(data||[]).map(p=>({...p,game:p.game||"Roblox",rarity:p.rarity||"common",item_type:p.item_type||"",available_stock:p.category==="account"?stock.get(p.id):undefined}));
 refreshSearchSuggestions();renderGameHub();renderProducts();renderSpotlight();renderCart();
}
function renderGameHub(){
 const games={"Blox Fruits":["Blox Fruits","Tài khoản, Gamepass, vật phẩm và dịch vụ Blox Fruits."],"Steal a Brainrot":["Steal a Brainrot","Tài khoản và vật phẩm Steal a Brainrot."],"Roblox":["Roblox","Robux và các sản phẩm Roblox tổng hợp."],"Grow a Garden":["Grow a Garden","Tài khoản và vật phẩm Grow a Garden."]};
 const data=games[selectedGame];$("game-banner-title").textContent=data?data[0]:"Khám phá bốn thế giới game";$("game-banner-copy").textContent=data?data[1]:"Chọn game để lọc sản phẩm và xem nhóm hàng phù hợp.";$("game-banner").dataset.theme=selectedGame||"all";$("shop-current-game").textContent=selectedGame==="all"?"Tất cả game":selectedGame;
 document.querySelectorAll("[data-jump-game]").forEach(b=>b.classList.toggle("active",b.dataset.jumpGame===selectedGame));renderRecentGames();
}
function renderRecentGames(){const host=$("recent-games");if(!host)return;let recent=[];try{recent=JSON.parse(localStorage.getItem("anbui-recent-games")||"[]")}catch{}host.innerHTML=recent.length?recent.map(g=>'<button type="button" data-jump-game="'+escapeHtml(g)+'">'+escapeHtml(g)+'</button>').join(""):'<small class="muted">Chưa có game gần đây.</small>';}
function chooseGame(game){selectedGame=game;try{sessionStorage.setItem("anbui-game",game);let r=JSON.parse(localStorage.getItem("anbui-recent-games")||"[]");r=[game,...r.filter(x=>x!==game)].slice(0,4);localStorage.setItem("anbui-recent-games",JSON.stringify(r));}catch{}renderGameHub();renderProducts();renderSpotlight();location.hash="#shop";}
function renderProducts(){
 $("gamepass-category-intro")?.classList.toggle("hidden",selectedFilter!=="item");$("service-category-intro")?.classList.toggle("hidden",selectedFilter!=="service");
 const stockFilter=$("product-stock-filter")?.value||"all",rarityFilter=$("product-rarity-filter")?.value||"all",typeFilter=($("product-type-filter")?.value||"").trim().toLowerCase(),maxPrice=Number($("product-price-max")?.value||0);
 let list=products.filter(p=>(selectedGame==="all"||p.game===selectedGame)&&(selectedFilter==="all"||(selectedFilter==="favorites"?savedProducts.has(String(p.id)):p.category===selectedFilter))&&(p.name+" "+(p.description||"")+" "+p.game+" "+(p.item_type||"")).toLowerCase().includes(searchTerm)&&(rarityFilter==="all"||p.rarity===rarityFilter)&&(!typeFilter||(p.item_type||"").toLowerCase().includes(typeFilter))&&(!maxPrice||p.price<=maxPrice)&&(stockFilter==="all"||(p.category==="account"&&(stockFilter==="available"?p.available_stock>0:p.available_stock===0))));
 const sort=$("product-sort")?.value||"newest";if(sort==="price-asc")list.sort((a,b)=>a.price-b.price);if(sort==="price-desc")list.sort((a,b)=>b.price-a.price);if(sort==="name")list.sort((a,b)=>a.name.localeCompare(b.name,"vi"));
 $("product-grid").innerHTML=list.length?list.map(p=>{const icon=p.category==="robux"?"R$":p.category==="service"?"⚡":p.category==="account"?"ACC":"✦",tag=p.category==="robux"?"ROBUX":p.category==="service"?"CÀY THUÊ":p.category==="account"?"ACC ROBLOX":"SẢN PHẨM",stock=p.category==="account"?(p.available_stock===undefined?"Kho kiểm tra khi mua":p.available_stock>0?"Còn "+p.available_stock+" acc":"Tạm hết hàng"):"",empty=p.category==="account"&&p.available_stock===0;return '<article class="product"><div class="product-image-wrap">'+(p.image_url?'<img class="product-image" src="'+escapeHtml(p.image_url)+'" alt="'+escapeHtml(p.name)+'" loading="lazy" onerror="this.onerror=null;this.remove();this.parentElement.classList.add(\'image-missing\')">':'<div class="product-image-fallback product-fallback-'+p.category+'"><span>'+icon+'</span><small>ANBUI · '+escapeHtml(p.game)+'</small></div>')+'<span class="product-image-tag">'+tag+'</span></div><div class="product-content"><small class="product-game-label">'+escapeHtml(p.game)+'</small>'+(p.item_type?'<small class="product-type-label">'+escapeHtml(p.item_type)+'</small>':"")+(p.rarity&&p.rarity!=="common"?'<small class="product-rarity-label">'+({uncommon:"Không phổ biến",rare:"Hiếm",epic:"Sử thi",legendary:"Huyền thoại"}[p.rarity]||"")+'</small>':"")+'<h3>'+escapeHtml(p.name)+'</h3><p>'+escapeHtml(p.description||"Sản phẩm tại ANBUI STORE.")+'</p>'+(stock?'<small class="product-stock '+(empty?"is-empty":"")+'">'+escapeHtml(stock)+'</small>':"")+'<button type="button" class="detail-link" data-detail="'+escapeHtml(p.id)+'">Xem nhanh →</button><div class="product-bottom"><span class="price">'+money(p.price)+'</span><div class="product-action-stack"><button type="button" class="btn btn-outline" data-add-cart="'+escapeHtml(p.id)+'">+ Giỏ hàng</button><button class="btn btn-primary buy-btn" data-buy="'+escapeHtml(p.id)+'" '+(empty||storeMaintenanceMode?"disabled":"")+'>'+(storeMaintenanceMode?"Bảo trì":"Đặt mua")+'</button></div></div></div></article>';}).join(""):'<div class="empty"><b>Chưa có sản phẩm phù hợp.</b><p>Thử đổi game, tìm kiếm hoặc xóa bớt bộ lọc.</p><button type="button" class="btn btn-outline" data-clear-filters>Xóa bộ lọc</button></div>';
}
function renderSpotlight(){const host=$("anbui-spotlight");if(!host)return;const p=products.find(x=>selectedGame==="all"||x.game===selectedGame);if(!p){host.innerHTML='<div class="spotlight-copy"><span class="eyebrow">ANBUI SPOTLIGHT</span><h2>Chưa có sản phẩm nổi bật</h2><p>Sản phẩm phù hợp sẽ xuất hiện khi shop đăng hàng.</p></div>';return;}host.innerHTML='<div class="spotlight-copy"><span class="eyebrow">ANBUI SPOTLIGHT · '+escapeHtml(p.game)+'</span><h2>'+escapeHtml(p.name)+'</h2><p>'+escapeHtml(p.description||"Sản phẩm nổi bật tại ANBUI.")+'</p><small>'+money(p.price)+'</small><div class="spotlight-actions"><button class="btn btn-primary" type="button" data-detail="'+escapeHtml(p.id)+'">Xem sản phẩm</button><button class="btn btn-outline" type="button" data-add-cart="'+escapeHtml(p.id)+'">Thêm vào giỏ</button></div></div>'+(p.image_url?'<img src="'+escapeHtml(p.image_url)+'" alt="'+escapeHtml(p.name)+'" loading="lazy">':'<div class="spotlight-art">✦</div>');}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }

function persistCart(){try{localStorage.setItem(cartStorageKey,JSON.stringify(cartItems))}catch{}}
function addToCart(id){if(storeMaintenanceMode){toast("Shop đang bảo trì và tạm dừng nhận đơn mới.");return;}const p=products.find(x=>String(x.id)===String(id));if(!p)return toast("Không tìm thấy sản phẩm.");if(p.category==="account"&&p.available_stock===0)return toast("Sản phẩm đã hết hàng.");const row=cartItems.find(x=>x.id===String(id));if(row){if(p.category==="account")return toast("Mỗi acc là một sản phẩm riêng.");if(row.quantity>=10)return toast("Mỗi sản phẩm tối đa 10 cái.");row.quantity++;}else cartItems.push({id:String(id),quantity:1});persistCart();renderCart();toast("Đã thêm vào giỏ hàng.");}
function renderCart(){const host=$("cart-items");if(!host)return;const rows=cartItems.map(x=>({item:x,p:products.find(p=>String(p.id)===x.id)})),total=rows.reduce((n,x)=>n+(x.p?x.p.price*x.item.quantity:0),0);$("cart-count").textContent=cartItems.reduce((n,x)=>n+x.quantity,0);$("cart-total").textContent=money(total);host.innerHTML=rows.length?rows.map(({item,p})=>!p?'<div class="cart-line"><b>Sản phẩm đã ngừng bán</b><button class="btn btn-outline" data-cart-remove="'+escapeHtml(item.id)+'">Xóa</button></div>':'<article class="cart-line"><div class="cart-line-main">'+(p.image_url?'<img src="'+escapeHtml(p.image_url)+'" alt="">':'<span class="cart-line-placeholder">✦</span>')+'<div><b>'+escapeHtml(p.name)+'</b><small>'+escapeHtml(p.game||"Roblox")+'</small><strong>'+money(p.price*item.quantity)+'</strong></div></div><div class="cart-line-controls">'+(p.category==="account"?"× 1":'<button type="button" data-cart-minus="'+escapeHtml(item.id)+'">−</button><span>'+item.quantity+'</span><button type="button" data-cart-plus="'+escapeHtml(item.id)+'">+</button>')+'<button class="cart-remove" type="button" data-cart-remove="'+escapeHtml(item.id)+'">Xóa</button></div></article>').join(""):'<p class="muted">Giỏ hàng đang trống. Quay lại cửa hàng để thêm sản phẩm.</p>';const blocked=rows.some(x=>!x.p||(x.p.category==="account"&&x.p.available_stock===0));$("cart-checkout-submit").disabled=!rows.length||blocked||storeMaintenanceMode;$("cart-checkout-submit").textContent=storeMaintenanceMode?"Shop đang bảo trì":blocked?"Kiểm tra sản phẩm trong giỏ":"Thanh toán "+money(total);}
function renderServiceProgress(status){if(["cancelled","refunded"].includes(status))return '<span>'+escapeHtml(statusLabel[status]||status)+'</span>';const phases=["pending","processing","completed"],n=phases.indexOf(status);return '<div class="service-order-progress">'+phases.map((p,i)=>'<span class="'+(i<=n?"done":"")+'">'+(p==="pending"?"Tiếp nhận":p==="processing"?"Đang làm":"Hoàn thành")+'</span>').join("")+'</div>';}

async function loadOrders(){
 if(!supabase||!currentUser)return;
 let {data,error}=await supabase.from("orders").select("id,product_id,product_name,amount,status,created_at,category,delivered_username,delivered_password,quantity").order("created_at",{ascending:false}).limit(100);
 if(error){const f=await supabase.from("orders").select("id,product_name,amount,status,created_at,category,delivered_username,delivered_password").order("created_at",{ascending:false}).limit(100);data=f.data?.map(x=>({...x,quantity:1}));error=f.error;}
 if(error){$("orders-list").innerHTML='<p class="muted">Không tải được đơn hàng.</p>';return;}
 const orders=data||[],normal=orders.filter(o=>o.category!=="account"),accounts=orders.filter(o=>o.category==="account");
 $("orders-list").innerHTML=normal.length?normal.map(o=>'<article class="order-row customer-order"><div class="customer-order-main"><b>'+escapeHtml(o.product_name)+'</b><div class="receipt-meta"><small>Mã biên nhận '+escapeHtml(o.id)+'</small><button class="copy-inline" data-copy-text="'+escapeHtml(o.id)+'">Sao chép mã</button><small>'+new Date(o.created_at).toLocaleString("vi-VN")+' · SL '+(o.quantity||1)+'</small></div><div class="order-tracking">'+(o.category==="service"?renderServiceProgress(o.status):'<small>'+escapeHtml(statusLabel[o.status]||o.status)+'</small>')+'</div></div><div class="customer-order-actions"><strong>'+money(o.amount)+'</strong>'+(o.product_id?'<button type="button" class="btn btn-outline" data-reorder="'+escapeHtml(o.product_id)+'">Mua lại</button>':'')+'<a href="#help">Hỗ trợ đơn</a></div></article>').join(""):'<p class="muted">Chưa có đơn hàng. Biên nhận sẽ xuất hiện ở đây sau khi mua.</p>';
 $("account-purchases-history").innerHTML=accounts.length?accounts.map(o=>'<tr><td><strong>'+escapeHtml(o.product_name)+'</strong><small class="account-history-date">'+new Date(o.created_at).toLocaleString("vi-VN")+'</small></td><td><strong>#'+escapeHtml(o.id.slice(0,8))+'</strong><button class="copy-inline" data-copy-text="'+escapeHtml(o.id)+'">Sao chép mã</button></td><td>'+(o.delivered_username&&o.delivered_password?'<div class="account-credential"><span>Tài khoản: <b>'+escapeHtml(o.delivered_username)+'</b><button class="copy-inline" data-copy-account="'+escapeHtml(o.delivered_username)+'">Sao chép</button></span><span>Mật khẩu: <b>'+escapeHtml(o.delivered_password)+'</b><button class="copy-inline" data-copy-account="'+escapeHtml(o.delivered_password)+'">Sao chép</button></span></div><button class="btn btn-outline" data-copy-account="'+escapeHtml(o.delivered_username+"\\n"+o.delivered_password)+'">Sao chép TK &amp; MK</button>':'<span class="delivery-pending">Shop đang chuẩn bị thông tin tài khoản.</span>')+'</td><td><strong>'+money(o.amount)+'</strong><small>'+escapeHtml(statusLabel[o.status]||o.status)+'</small></td><td>'+(o.product_id?'<button class="btn btn-outline" data-reorder="'+escapeHtml(o.product_id)+'">Mua lại</button>':'—')+'</td></tr>').join(""):'<tr><td colspan="5" class="muted">Chưa mua tài khoản. Khi mua, thông tin được lưu ở đây.</td></tr>';
 renderMemberHub(orders);const sel=$("support-order-id");if(sel)sel.innerHTML='<option value="">Không chọn đơn</option>'+orders.map(o=>'<option value="'+escapeHtml(o.id)+'">'+escapeHtml(o.product_name)+' · '+escapeHtml(o.id.slice(0,8))+'</option>').join("");
}
function renderMemberHub(orders){const n=orders.filter(o=>o.status==="completed").length,level=n>=30?"Huyền thoại":n>=10?"Cao thủ":n>=3?"Thành viên bạc":"Tân thủ ANBUI",target=n<3?3:n<10?10:n<30?30:30;$("member-level").textContent=level;$("member-progress").textContent=n>=30?"Đã đạt cấp cao nhất hiện tại.":"Đã hoàn thành "+n+"/"+target+" đơn để mở mốc tiếp theo.";const badges=["✦ Thành viên"];if(n>=1)badges.push("✓ Khách đã mua");if(n>=10)badges.push("⚡ Cao thủ");$("member-badges").innerHTML=badges.map(x=>'<span>'+x+'</span>').join("");$("member-notifications").innerHTML='<h3>Trung tâm thông báo</h3>'+(orders.length?orders.slice(0,5).map(o=>'<div class="member-notice-item"><b>'+escapeHtml(o.product_name)+'</b><small>'+escapeHtml(statusLabel[o.status]||o.status)+' · '+new Date(o.created_at).toLocaleString("vi-VN")+'</small></div>').join(""):'<p class="muted">Chưa có cập nhật đơn hàng.</p>');}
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
  notice("deposit-result","Đã tạo yêu cầu nạp "+money(amount)+". Mã chuyển khoản: "+d.deposit_code); if($("payment-instructions")) $("payment-instructions").innerHTML="<b>Số tiền:</b> "+money(amount)+"<br><b>"+escapeHtml(d.deposit_code)+"</b> <button type=\"button\" class=\"copy-inline\" data-copy-text=\""+escapeHtml(d.deposit_code)+"\">Sao chép nội dung</button><br><small>Chỉ cộng tiền sau khi hệ thống xác minh giao dịch.</small>";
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
loadProducts();void loadStoreSettings();


let adminUsersCache=[], adminOrdersCache=[], adminProductsCache=[], adminCouponsCache=[];


async function loadMySupportTickets(){if(!supabase||!currentUser)return;const host=$("my-support-tickets");if(!host)return;const {data,error}=await supabase.from("support_tickets").select("id,subject,message,status,admin_reply,created_at").order("created_at",{ascending:false}).limit(30);if(error){host.innerHTML='<p class="muted">Chưa tải được ticket. Kiểm tra migration support.</p>';return;}const labels={open:"Đang chờ",in_progress:"Đang xử lý",resolved:"Đã giải quyết"};host.innerHTML=data?.length?data.map(t=>'<article class="support-ticket"><b>'+escapeHtml(t.subject)+'</b><small>'+new Date(t.created_at).toLocaleString("vi-VN")+' · '+labels[t.status]+'</small><p>'+escapeHtml(t.message)+'</p>'+(t.admin_reply?'<div class="support-reply"><b>ANBUI phản hồi</b><p>'+escapeHtml(t.admin_reply)+'</p></div>':'<small>Chưa có phản hồi.</small>')+'</article>').join(""):'<p class="muted">Bạn chưa gửi yêu cầu hỗ trợ nào.</p>';}
async function loadAdminSupportTickets(){const host=$("admin-support-tickets");if(!host||currentRole!=="admin")return;const {data,error}=await supabase.from("support_tickets").select("id,order_id,subject,message,status,admin_reply,created_at,profiles(email)").order("created_at",{ascending:false}).limit(100);if(error){host.innerHTML='<p class="muted">Chạy migration support_and_audit để bật hộp thư hỗ trợ.</p>';return;}host.innerHTML=data?.length?'<table class="admin-table"><thead><tr><th>Khách</th><th>Yêu cầu</th><th>Đơn</th><th>Phản hồi</th></tr></thead><tbody>'+data.map(t=>'<tr><td>'+escapeHtml(t.profiles?.email||"—")+'</td><td><b>'+escapeHtml(t.subject)+'</b><p>'+escapeHtml(t.message)+'</p><small>'+escapeHtml(t.status)+'</small></td><td>'+escapeHtml(t.order_id||"—")+'</td><td><form data-ticket-id="'+t.id+'"><textarea name="reply" rows="2" required maxlength="2000">'+escapeHtml(t.admin_reply||"")+'</textarea><select name="status"><option value="open" '+(t.status==="open"?"selected":"")+'>Đang chờ</option><option value="in_progress" '+(t.status==="in_progress"?"selected":"")+'>Đang xử lý</option><option value="resolved" '+(t.status==="resolved"?"selected":"")+'>Đã giải quyết</option></select><button class="btn btn-primary" type="submit">Gửi</button></form></td></tr>').join("")+'</tbody></table>':'<p class="muted">Chưa có yêu cầu hỗ trợ.</p>';}
async function loadProductAudit(){const host=$("admin-product-audit");if(!host||currentRole!=="admin")return;const {data,error}=await supabase.from("product_audit_log").select("product_name,action,old_data,new_data,created_at").order("created_at",{ascending:false}).limit(100);if(error){host.innerHTML='<p class="muted">Chạy migration support_and_audit để bật nhật ký.</p>';return;}const labels={created:"Tạo mới",updated:"Chỉnh sửa",deleted:"Xóa"};host.innerHTML=data?.length?'<table class="admin-table"><thead><tr><th>Thời gian</th><th>Sản phẩm</th><th>Hành động</th><th>Chi tiết</th></tr></thead><tbody>'+data.map(x=>{const changes=[];for(const k of ["name","price","category","game","active","image_url"])if(x.old_data&&x.new_data&&x.old_data[k]!==x.new_data[k])changes.push(k+" đã thay đổi");return '<tr><td>'+new Date(x.created_at).toLocaleString("vi-VN")+'</td><td>'+escapeHtml(x.product_name)+'</td><td>'+labels[x.action]+'</td><td>'+escapeHtml(changes.join(", ")||"Ghi nhận thay đổi")+'</td></tr>';}).join("")+'</tbody></table>':'<p class="muted">Chưa có lịch sử thay đổi.</p>';}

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

function renderAdminProducts(){const host=$("admin-products");if(!host)return;host.innerHTML=adminProductsCache.length?'<table class="admin-table"><thead><tr><th>Chọn</th><th>Ảnh</th><th>Sản phẩm</th><th>Game</th><th>Vốn / giá</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>'+adminProductsCache.map(p=>'<tr><td><input type="checkbox" data-product-select="'+p.id+'"></td><td>'+(p.image_url?'<img class="admin-product-thumb" src="'+escapeHtml(p.image_url)+'" alt="">':'—')+'</td><td><b>'+escapeHtml(p.name)+'</b></td><td>'+escapeHtml(p.game||"Roblox")+'<small>'+escapeHtml(p.category)+'</small></td><td><small>Vốn '+(p.cost_price==null?"chưa nhập":money(p.cost_price))+'</small><br>'+money(p.price)+'</td><td>'+(p.active?'<span class="admin-role">Đang bán</span>':'Đã ẩn')+'</td><td><button type="button" class="btn btn-outline" data-edit-product="'+p.id+'">Sửa</button> <button type="button" class="btn btn-outline" data-duplicate-product="'+p.id+'">Sao chép</button> <button type="button" class="btn btn-outline" data-toggle-product="'+p.id+'">'+(p.active?"Ẩn":"Hiện")+'</button> <button type="button" class="btn btn-danger" data-delete-product="'+p.id+'">Xóa</button></td></tr>').join("")+'</tbody></table>':'<p class="muted admin-empty">Chưa có sản phẩm. Hãy thêm sản phẩm đầu tiên.</p>';}
function resetAdminProductForm(){
 $("admin-product-form")?.reset(); $("admin-product-id").value=""; $("admin-product-image").value=""; $("admin-product-cost").value=""; $("admin-product-low-stock").value="3"; $("admin-product-game").value="Blox Fruits"; $("admin-product-rarity").value="common"; $("admin-product-type").value=""; $("admin-product-image-preview").textContent="Xem trước ảnh sản phẩm"; $("admin-product-active").checked=true; $("admin-product-form-title").textContent="Thêm sản phẩm mới"; $("admin-product-result").classList.add("hidden");
}
async function loadAccountStock(){
 const select=$("account-stock-product"),host=$("account-stock-summary");if(!select||!host||!supabase||currentRole!=="admin")return;
 const accounts=adminProductsCache.filter(p=>p.category==="account");select.innerHTML=accounts.length?accounts.map(p=>'<option value="'+p.id+'">'+escapeHtml(p.name)+'</option>').join(""):'<option value="">Chưa có sản phẩm Acc Roblox</option>';
 if(!accounts.length){host.innerHTML='<p class="muted">Hãy tạo sản phẩm thuộc danh mục Acc Roblox trước.</p>';adminLowStockProducts=[];renderAdminWorkQueue();return;}
 const {data,error}=await supabase.from("account_inventory").select("product_id,status");
 if(error){host.innerHTML='<p class="notice">Không tải được kho acc: '+escapeHtml(error.message)+'</p>';return;}
 const counts={};(data||[]).forEach(x=>{counts[x.product_id]=counts[x.product_id]||{available:0,sold:0};counts[x.product_id][x.status]=(counts[x.product_id][x.status]||0)+1;});
 adminLowStockProducts=accounts.filter(p=>(counts[p.id]?.available||0)<=Number(p.low_stock_threshold??3));
 host.innerHTML='<div class="stock-summary-grid">'+accounts.map(p=>{const n=counts[p.id]?.available||0,low=n<=Number(p.low_stock_threshold??3);return '<div class="stock-summary-card '+(low?"stock-low":"")+'"><b>'+escapeHtml(p.name)+'</b><span>Còn '+n+' acc</span><small>Đã bán '+(counts[p.id]?.sold||0)+'</small>'+(low?'<strong class="stock-warning">Sắp hết hàng</strong>':"")+'</div>';}).join("")+'</div>';renderAdminWorkQueue();
}
async function loadAdminProducts(){
 const host=$("admin-products");if(!host||!supabase||currentRole!=="admin")return;
 let {data,error}=await supabase.from("products").select("id,name,description,price,category,active,image_url,created_at,game,cost_price,low_stock_threshold,rarity,item_type").order("created_at",{ascending:false});
 if(error&&/game|cost_price|low_stock_threshold|rarity|item_type|column/i.test(error.message||"")){const f=await supabase.from("products").select("id,name,description,price,category,active,image_url,created_at").order("created_at",{ascending:false});data=f.data?.map(p=>({...p,game:"Roblox",cost_price:null,low_stock_threshold:3,rarity:"common",item_type:""}));error=f.error;}
 if(error){host.innerHTML='<p class="notice">Không tải được sản phẩm: '+escapeHtml(error.message)+'</p>';return;}adminProductsCache=data||[];renderAdminProducts();await loadAccountStock();
}
const statusLabel={pending:"Chờ xử lý",processing:"Đang xử lý",completed:"Hoàn thành",cancelled:"Đã hủy",refunded:"Đã hoàn tiền"};
function adminStatusOptions(status,id){return '<select class="admin-status-select" data-order-status="'+id+'">'+Object.entries(statusLabel).map(([v,l])=>'<option value="'+v+'" '+(v===status?'selected':'')+'>'+l+'</option>').join("")+'</select>';}
function renderAdminOrders(){
 const term=($("admin-order-search")?.value||"").trim().toLowerCase(),statusFilter=$("admin-order-status-filter")?.value||"all";
 const rows=adminOrdersCache.filter(o=>(statusFilter==="all"||o.status===statusFilter)&&(o.product_name+" "+o.customer_email+" "+o.roblox_username+" "+o.id).toLowerCase().includes(term));
 $("admin-all-orders").innerHTML=rows.length?'<table class="admin-table"><thead><tr><th>Mã đơn</th><th>Khách</th><th>Sản phẩm</th><th>Giá trị</th><th>Vốn / lãi</th><th>Trạng thái</th><th>Giao acc</th><th>Ngày</th></tr></thead><tbody>'+rows.map(o=>'<tr><td title="'+escapeHtml(o.id)+'">'+o.id.slice(0,8)+'</td><td>'+escapeHtml(o.customer_email||"—")+'</td><td>'+escapeHtml(o.product_name)+'<br><small>SL '+(o.quantity||1)+' · '+escapeHtml(o.category||"item")+'</small></td><td>'+money(o.amount)+'</td><td>'+(o.cost_amount==null?'<small class="muted">Chưa có giá vốn</small>':'<small>Vốn '+money(o.cost_amount)+'</small><br><b>'+money(Number(o.amount)-Number(o.cost_amount))+'</b>')+'</td><td>'+adminStatusOptions(o.status,o.id)+'</td><td>'+(o.category==="account"?(o.delivered_username&&o.delivered_password?'<span class="admin-role">Đã giao</span>':'<span class="muted">Kiểm tra kho</span>'):"—")+'</td><td>'+new Date(o.created_at).toLocaleString("vi-VN")+'</td></tr>').join("")+'</tbody></table>':'<p class="muted admin-empty">Không có đơn phù hợp. Thử bỏ bộ lọc trạng thái hoặc từ khóa.</p>';
 const completed=adminOrdersCache.filter(o=>o.status==="completed"),known=completed.filter(o=>o.cost_amount!=null);
 $("admin-stat-total").textContent=adminOrdersCache.length;$("admin-stat-robux").textContent=adminOrdersCache.filter(o=>o.category==="robux").length;$("admin-stat-completed").textContent=completed.length;$("admin-stat-revenue").textContent=money(completed.reduce((n,o)=>n+Number(o.amount||0),0));
 const profit=known.reduce((n,o)=>n+Number(o.amount)-Number(o.cost_amount),0);$("admin-stat-profit").textContent=known.length?money(profit):"Chưa có dữ liệu";
 const robux=adminOrdersCache.filter(o=>o.category==="robux");$("admin-robux-orders").innerHTML=robux.length?'<table class="admin-table"><thead><tr><th>Khách</th><th>Gói Robux</th><th>Username</th><th>Giá trị</th><th>Trạng thái</th><th>Cập nhật</th></tr></thead><tbody>'+robux.map(o=>'<tr><td>'+escapeHtml(o.customer_email||"—")+'</td><td>'+escapeHtml(o.product_name)+'</td><td>'+escapeHtml(o.roblox_username||"—")+'</td><td>'+money(o.amount)+'</td><td>'+escapeHtml(statusLabel[o.status]||o.status)+'</td><td>'+adminStatusOptions(o.status,o.id)+'</td></tr>').join("")+'</tbody></table>':'<p class="muted admin-empty">Chưa có đơn Robux.</p>';
 renderAdminWorkQueue();
}
function renderAdminWorkQueue(){const host=$("admin-work-queue");if(!host)return;const pending=adminOrdersCache.filter(o=>o.status==="pending").length,working=adminOrdersCache.filter(o=>o.status==="processing").length,undelivered=adminOrdersCache.filter(o=>o.category==="account"&&!o.delivered_username&&o.status!=="cancelled").length,low=adminLowStockProducts.length;host.innerHTML='<h3>Việc cần xử lý</h3><div class="work-queue-grid"><div><b>'+pending+'</b><span>Đơn chờ</span></div><div><b>'+working+'</b><span>Đang thực hiện</span></div><div><b>'+undelivered+'</b><span>Acc chưa giao</span></div><div class="'+(low?"queue-warning":"")+'"><b>'+low+'</b><span>Kho sắp hết</span></div></div>'+(low?'<p class="stock-warning">Cần nhập thêm: '+adminLowStockProducts.map(p=>escapeHtml(p.name)).join(" · ")+'</p>':"");}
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
  supabase.from("orders").select("id,user_id,product_id,product_name,amount,status,created_at,roblox_username,category,delivered_username,delivered_password,quantity,cost_amount,checkout_group_id,profiles(email)").order("created_at",{ascending:false}).limit(500),
  supabase.from("deposit_requests").select("id,user_id,deposit_code,amount,status,bank_reference,created_at,profiles(email)").order("created_at",{ascending:false}).limit(500)
 ]);
 if(usersRes.error){$("admin-users").innerHTML='<p class="notice">Không tải được danh sách tài khoản: '+escapeHtml(usersRes.error.message)+'</p>';}else{adminUsersCache=usersRes.data||[];renderAdminUsers();}
 if(ordersRes.error){$("admin-all-orders").innerHTML='<p class="notice">Không tải được đơn hàng: '+escapeHtml(ordersRes.error.message)+'</p>';$("admin-robux-orders").innerHTML='<p class="muted">Không tải được đơn Robux.</p>';adminOrdersCache=[];}else{adminOrdersCache=(ordersRes.data||[]).map(o=>({...o,customer_email:o.profiles?.email||""}));renderAdminOrders();}
 if(depositsRes.error){$("admin-deposits").innerHTML='<p class="notice">Không tải được yêu cầu nạp: '+escapeHtml(depositsRes.error.message)+'</p>';}else{renderAdminDeposits((depositsRes.data||[]).map(d=>({...d,customer_email:d.profiles?.email||""})));}await Promise.all([loadAdminSupportTickets(),loadProductAudit()]);
}
function renderAdminDeposits(rows){const host=$("admin-deposits");if(!host)return;const pending=rows.filter(d=>d.status==="pending");host.innerHTML=pending.length?'<table class="admin-table"><thead><tr><th>Mã nạp</th><th>Khách hàng</th><th>Số tiền</th><th>Ngày tạo</th><th>Mã giao dịch / ghi chú</th><th>Thao tác</th></tr></thead><tbody>'+pending.map(d=>'<tr><td><b>'+escapeHtml(d.deposit_code)+'</b></td><td>'+escapeHtml(d.customer_email||"—")+'</td><td>'+money(d.amount)+'</td><td>'+new Date(d.created_at).toLocaleString("vi-VN")+'</td><td><input class="admin-search" data-deposit-ref="'+d.id+'" placeholder="Mã GD ngân hàng (không bắt buộc)" value=""></td><td><button class="btn btn-primary" data-deposit-approve="'+d.id+'">Xác nhận đã nhận</button> <button class="btn btn-outline" data-deposit-reject="'+d.id+'">Từ chối</button></td></tr>').join("")+'</tbody></table>':'<p class="muted admin-empty">Không có yêu cầu nạp QR đang chờ duyệt.</p>';}
$("admin-deposits")?.addEventListener("click",async e=>{const approve=e.target.closest("[data-deposit-approve]"),reject=e.target.closest("[data-deposit-reject]");if(!approve&&!reject)return;if(currentRole!=="admin")return toast("Không có quyền quản trị.");const id=(approve||reject).dataset.depositApprove||(approve||reject).dataset.depositReject;const ref=$("admin-deposits").querySelector('[data-deposit-ref="'+id+'"]')?.value.trim()||"";if(approve&&!confirm("Xác nhận đã nhận "+id+" và cộng đúng số tiền yêu cầu vào ví khách?"))return;if(reject&&!confirm("Từ chối yêu cầu nạp tiền này?"))return;const {data,error}=await supabase.rpc("admin_review_deposit",{p_deposit_id:id,p_approve:!!approve,p_bank_reference:ref||null});if(error){toast("Không xử lý được: "+error.message);return;}toast(data|| (approve?"Đã xác nhận và cộng tiền vào ví.":"Đã từ chối yêu cầu nạp."));await Promise.all([loadAdminDashboard(),loadDepositHistory()]);});

function updateAdminImagePreview(){const host=$("admin-product-image-preview"),url=$("admin-product-image")?.value.trim();if(!host)return;host.innerHTML=url?'<img src="'+escapeHtml(url)+'" alt="Xem trước ảnh">':'Xem trước ảnh sản phẩm';}
$("admin-product-image")?.addEventListener("input",updateAdminImagePreview);
$("admin-product-form")?.addEventListener("submit",async e=>{
 e.preventDefault(); if(currentRole!=="admin")return notice("admin-product-result","Không có quyền quản trị.");
 const id=$("admin-product-id").value||null;
 const cost=$("admin-product-cost").value.trim();const payload={rarity:$("admin-product-rarity").value,item_type:$("admin-product-type").value.trim(),name:$("admin-product-name").value.trim(),description:$("admin-product-description").value.trim(),category:$("admin-product-category").value,game:$("admin-product-game").value,price:Number($("admin-product-price").value),cost_price:cost===""?null:Number(cost),low_stock_threshold:Number($("admin-product-low-stock").value||3),image_url:$("admin-product-image").value.trim()||null,active:$("admin-product-active").checked};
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
  const {data:product,error:productError}=await supabase.from("products").insert({name,description:$("listing-description").value.trim(),category:"account",game:$("listing-game").value,price,image_url:$("listing-image").value.trim()||null,active:true}).select("id").single();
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
 if(edit){const p=adminProductsCache.find(x=>x.id===edit.dataset.editProduct);if(!p)return;$("admin-product-id").value=p.id;$("admin-product-name").value=p.name;$("admin-product-description").value=p.description||"";$("admin-product-image").value=p.image_url||"";updateAdminImagePreview();$("admin-product-category").value=p.category;$("admin-product-game").value=p.game||"Roblox";$("admin-product-price").value=p.price;$("admin-product-cost").value=p.cost_price??"";$("admin-product-low-stock").value=p.low_stock_threshold??3;$("admin-product-rarity").value=p.rarity||"common";$("admin-product-type").value=p.item_type||"";$("admin-product-active").checked=!!p.active;$("admin-product-form-title").textContent="Chỉnh sửa sản phẩm";$("admin-product-name").focus();return;}
 if(toggle){const p=adminProductsCache.find(x=>x.id===toggle.dataset.toggleProduct);if(!p)return;const {error}=await supabase.from("products").update({active:!p.active}).eq("id",p.id);if(error){toast("Không đổi được trạng thái: "+error.message);return;}toast(p.active?"Đã ẩn sản phẩm.":"Đã hiển thị sản phẩm.");await Promise.all([loadAdminProducts(),loadProducts()]);return;}
 if(del){const p=adminProductsCache.find(x=>x.id===del.dataset.deleteProduct);if(!p||!confirm('Xóa sản phẩm "'+p.name+'"?'))return;
  const {count,error:countError}=await supabase.from("orders").select("id",{count:"exact",head:true}).eq("product_id",p.id);
  if(countError){toast("Không kiểm tra được lịch sử đơn: "+countError.message);return;}
  const result=count>0?await supabase.from("products").update({active:false}).eq("id",p.id):await supabase.from("products").delete().eq("id",p.id);
  if(result.error){toast("Không xóa được sản phẩm: "+result.error.message);return;}
  toast(count>0?"Sản phẩm đã có đơn hàng nên được ẩn để giữ lịch sử.":"Đã xóa sản phẩm.");await Promise.all([loadAdminProducts(),loadProducts()]);
 }
});

function selectedAdminProductIds(){return [...document.querySelectorAll("#admin-products [data-product-select]:checked")].map(x=>x.dataset.productSelect);}
async function runAdminBulkUpdate(payload,label){
 if(currentRole!=="admin")return toast("Không có quyền quản trị.");
 const ids=selectedAdminProductIds();if(!ids.length)return toast("Chọn ít nhất một sản phẩm.");
 if(!confirm(label+" cho "+ids.length+" sản phẩm đã chọn?"))return;
 const {error}=await supabase.from("products").update(payload).in("id",ids);
 if(error){toast("Không cập nhật được: "+error.message);return;}
 toast("Đã cập nhật "+ids.length+" sản phẩm.");
 await Promise.all([loadAdminProducts(),loadProducts(),loadProductAudit()]);
}
$("admin-select-all-products")?.addEventListener("change",e=>document.querySelectorAll("#admin-products [data-product-select]").forEach(x=>x.checked=e.target.checked));
$("admin-bulk-hide")?.addEventListener("click",()=>runAdminBulkUpdate({active:false},"Ẩn sản phẩm"));
$("admin-bulk-show")?.addEventListener("click",()=>runAdminBulkUpdate({active:true},"Hiển thị sản phẩm"));
$("admin-bulk-apply-category")?.addEventListener("click",()=>{const category=$("admin-bulk-category").value;if(!category)return toast("Chọn danh mục mới trước.");runAdminBulkUpdate({category},"Đổi danh mục thành "+category);});
$("admin-bulk-apply-price")?.addEventListener("click",()=>{const price=Number($("admin-bulk-price").value);if(!Number.isSafeInteger(price)||price<1||price>50000000)return toast("Giá bán phải từ 1 đến 50.000.000đ.");runAdminBulkUpdate({price},"Cập nhật giá bán thành "+money(price));});

$("admin-refresh")?.addEventListener("click",loadAdminDashboard);
$("admin-products")?.addEventListener("click",async e=>{const b=e.target.closest("[data-duplicate-product]");if(!b)return;if(currentRole!=="admin")return toast("Không có quyền quản trị.");const p=adminProductsCache.find(x=>x.id===b.dataset.duplicateProduct);if(!p)return;const {error}=await supabase.from("products").insert({name:p.name+" (bản sao)",description:p.description,category:p.category,game:p.game||"Roblox",rarity:p.rarity||"common",item_type:p.item_type||"",price:p.price,cost_price:p.cost_price??null,low_stock_threshold:p.low_stock_threshold??3,image_url:p.image_url,active:false});if(error){toast("Không sao chép được: "+error.message);return;}toast("Đã tạo bản sao ở trạng thái ẩn.");await Promise.all([loadAdminProducts(),loadProductAudit()]);});
$("admin-user-search")?.addEventListener("input",renderAdminUsers);
$("admin-order-search")?.addEventListener("input",renderAdminOrders);
$("admin-order-status-filter")?.addEventListener("change",renderAdminOrders);
function exportAdminCsv(filename,headers,rows){
 const safe=value=>{let s=String(value??"");if("=+-@".includes(s[0])||s[0]==="\t"||s[0]==="\r")s="’"+s;return '"' + s.replace(/"/g,'""') + '"';};
 const csv="\uFEFF"+[headers,...rows].map(row=>row.map(safe).join(",")).join("\r\n");
 const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8;"}));
 const link=document.createElement("a");link.href=url;link.download=filename;document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
}
$("admin-export-orders")?.addEventListener("click",()=>{if(currentRole!=="admin")return toast("Không có quyền quản trị.");const rows=adminOrdersCache.map(o=>[o.id,o.customer_email,o.product_name,o.category,o.quantity||1,o.amount,o.cost_amount??"",o.cost_amount==null?"":Number(o.amount)-Number(o.cost_amount),statusLabel[o.status]||o.status,o.roblox_username||"",new Date(o.created_at).toLocaleString("vi-VN")]);exportAdminCsv("anbui-don-hang.csv",["Mã đơn","Email khách","Sản phẩm","Danh mục","Số lượng","Doanh thu","Giá vốn","Lợi nhuận","Trạng thái","Roblox username","Ngày tạo"],rows);toast("Đã xuất danh sách đơn hàng CSV.");});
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

$("support-ticket-form")?.addEventListener("submit",async e=>{e.preventDefault();if(!currentUser){openAuth();return;}const b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{const {data,error}=await supabase.rpc("create_support_ticket",{p_subject:$("support-subject").value.trim(),p_message:$("support-message").value.trim(),p_order_id:$("support-order-id").value||null});if(error)throw error;notice("support-result","Đã gửi yêu cầu hỗ trợ. Mã: "+data);e.currentTarget.reset();await loadMySupportTickets();}catch(err){notice("support-result",/create_support_ticket|function.*not found/i.test(err.message||"")?"Chạy migration 20261224_support_and_audit.sql trong Supabase trước.":err.message);}finally{b.disabled=false;}});
$("admin-support-tickets")?.addEventListener("submit",async e=>{const form=e.target.closest("[data-ticket-id]");if(!form)return;e.preventDefault();if(currentRole!=="admin")return toast("Không có quyền quản trị.");const fd=new FormData(form),{error}=await supabase.rpc("admin_reply_support_ticket",{p_ticket_id:form.dataset.ticketId,p_reply:String(fd.get("reply")||"").trim(),p_status:String(fd.get("status")||"in_progress")});if(error){toast(error.message);return;}toast("Đã phản hồi khách hàng.");await Promise.all([loadAdminSupportTickets(),loadMySupportTickets()]);});
$("help-search")?.addEventListener("input",e=>{const q=e.target.value.toLowerCase();document.querySelectorAll("#help-faq-list details").forEach(d=>d.hidden=!d.textContent.toLowerCase().includes(q));});
$("announcement-close")?.addEventListener("click",()=>{$("announcement-bar").hidden=true;try{sessionStorage.setItem("anbui-announcement-hidden","1")}catch{}});
try{if(sessionStorage.getItem("anbui-announcement-hidden")==="1")$("announcement-bar").hidden=true;}catch{}
$("store-preview-button")?.addEventListener("click",()=>{const description=$("store-hero-description").value.trim(),message=$("store-maintenance-message").value.trim(),maintenance=$("store-maintenance-mode").checked;$("hero-description").textContent=description||storeHeroDescription;$("maintenance-message").textContent=message||storeMaintenanceMessage;$("maintenance-banner").classList.toggle("hidden",!maintenance);toast("Đang xem trước nội dung, chưa lưu.");});
$("admin-store-settings-form")?.addEventListener("submit",async e=>{e.preventDefault();if(currentRole!=="admin")return notice("store-settings-result","Không có quyền quản trị.");const b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{const {data,error}=await supabase.rpc("admin_update_store_settings",{p_hero_description:$("store-hero-description").value.trim(),p_maintenance_mode:$("store-maintenance-mode").checked,p_maintenance_message:$("store-maintenance-message").value.trim(),p_announcement:$("store-announcement").value.trim()});if(error)throw error;notice("store-settings-result",data||"Đã lưu cài đặt.");await loadStoreSettings();}catch(err){notice("store-settings-result",/admin_update_store_settings|function.*not found/i.test(err.message||"")?"Chạy migration 20261224_store_settings_and_price_history.sql trong Supabase trước.":err.message);}finally{b.disabled=false;}});
function routePages(){
 const id=(location.hash||"#home").slice(1);
 const pages=["home","cart","deposit","account","orders","help",...(currentRole==="admin"?["admin"]:[])];
 const target=document.getElementById(id),section=target?.closest(".page-section");
 const page=pages.includes(id)?id:(section?.id|| (target?.closest(".home-page")?"home":"notfound"));
 document.querySelector(".home-page")?.classList.toggle("active",page==="home");$("not-found")?.classList.toggle("active",page==="notfound");
 document.querySelectorAll(".page-section").forEach(x=>x.classList.toggle("active",x.id===page));
 document.querySelectorAll(".main-nav a").forEach(x=>x.classList.toggle("active",x.getAttribute("href")==="#"+page));
}
window.addEventListener("hashchange",routePages);routePages();
$("game-nav-toggle")?.addEventListener("click",()=>{const menu=$("game-nav-menu"),on=menu.classList.toggle("is-open");$("game-nav-toggle").setAttribute("aria-expanded",String(on));});
$("focus-mode-toggle")?.addEventListener("click",()=>{const on=document.body.classList.toggle("focus-mode");$("focus-mode-toggle").setAttribute("aria-pressed",String(on));$("focus-mode-toggle").textContent=on?"Thoát chế độ tập trung":"Chế độ tập trung";});
$("product-sort")?.addEventListener("change",renderProducts);$("product-stock-filter")?.addEventListener("change",renderProducts);$("product-price-max")?.addEventListener("input",renderProducts);$("product-rarity-filter")?.addEventListener("change",renderProducts);$("product-type-filter")?.addEventListener("input",renderProducts);
document.addEventListener("keydown",e=>{if(e.key==="/"&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||"")){e.preventDefault();$("product-search")?.focus();}if(e.key==="Escape"){$("game-nav-menu")?.classList.remove("is-open");$("game-nav-toggle")?.setAttribute("aria-expanded","false");}});
document.addEventListener("click",e=>{
 const game=e.target.closest("[data-jump-game]");if(game){chooseGame(game.dataset.jumpGame);return;}
 if(e.target.closest("[data-game-reset]")){selectedGame="all";try{sessionStorage.setItem("anbui-game","all")}catch{}renderGameHub();renderProducts();renderSpotlight();return;}
 const add=e.target.closest("[data-add-cart]");if(add){addToCart(add.dataset.addCart);return;}
 const detailAdd=e.target.closest("[data-detail-add-cart]");if(detailAdd){addToCart(detailAdd.dataset.detailAddCart);detailDialog.close();return;}
 const minus=e.target.closest("[data-cart-minus]"),plus=e.target.closest("[data-cart-plus]"),remove=e.target.closest("[data-cart-remove]");
 if(minus||plus||remove){const el=minus||plus||remove,id=el.dataset.cartMinus||el.dataset.cartPlus||el.dataset.cartRemove,row=cartItems.find(x=>x.id===id);if(remove)cartItems=cartItems.filter(x=>x.id!==id);else if(row)row.quantity=Math.max(1,Math.min(10,row.quantity+(plus?1:-1)));persistCart();renderCart();return;}
 const again=e.target.closest("[data-reorder]");if(again){const p=products.find(x=>String(x.id)===again.dataset.reorder);if(!p){toast("Sản phẩm cũ đã ngừng bán.");return;}addToCart(p.id);location.hash="#cart";return;}
 if(e.target.closest("#cart-clear")){cartItems=[];persistCart();renderCart();toast("Đã xóa giỏ hàng.");return;}
 if(e.target.closest("[data-clear-filters]")){$("product-search").value="";searchTerm="";$("product-stock-filter").value="all";$("product-rarity-filter").value="all";$("product-type-filter").value="";$("product-price-max").value="";selectedGame="all";selectedFilter="all";document.querySelectorAll(".filter").forEach(b=>b.classList.toggle("active",b.dataset.filter==="all"));renderGameHub();renderProducts();renderSpotlight();return;}
});
$("cart-checkout-form")?.addEventListener("submit",async e=>{e.preventDefault();if(!currentUser){openAuth();return;}if(!cartItems.length)return;const b=$("cart-checkout-submit");b.disabled=true;b.textContent="Đang kiểm tra kho và thanh toán…";$("cart-checkout-result").classList.add("hidden");try{const {data,error}=await supabase.rpc("place_cart_order",{p_items:cartItems.map(x=>({product_id:x.id,quantity:x.quantity})),p_roblox_username:$("cart-roblox-username").value.trim(),p_note:$("cart-note").value.trim()});if(error)throw error;const ids=(data?.orders||[]).map(o=>"#"+String(o.id).slice(0,8)).join(", ");cartItems=[];persistCart();renderCart();e.currentTarget.reset();notice("cart-checkout-result","Thanh toán thành công · "+money(data.total)+" · "+ids+". Xem biên nhận ở mục Đơn hàng.");await Promise.all([loadWallet(),loadOrders()]);toast("Đã thanh toán giỏ hàng.");}catch(err){notice("cart-checkout-result",/place_cart_order|function.*not found|could not find the function/i.test(err.message||"")?"Chạy migration 20261224_cart_game_spotlight_profit.sql trong Supabase trước khi thanh toán giỏ hàng.":err.message||"Không thể thanh toán.");}finally{renderCart();b.disabled=!cartItems.length;b.textContent=cartItems.length?"Thanh toán giỏ hàng":"Giỏ hàng đã thanh toán";}});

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
async function openProductDetail(id){
 const p=products.find(x=>String(x.id)===String(id));if(!p)return;
 const related=products.filter(x=>x.id!==p.id&&x.game===p.game).slice(0,3);
 const stock=p.category==="account"?(p.available_stock===undefined?"Kho được kiểm tra khi thanh toán":p.available_stock>0?"Còn "+p.available_stock+" acc":"Tạm hết hàng"):"";
 detailDialog.innerHTML='<button type="button" class="detail-close" aria-label="Đóng">×</button><span class="eyebrow">CHI TIẾT SẢN PHẨM · '+escapeHtml(p.game||"Roblox")+'</span>'+(p.item_type?'<small class="product-type-label">'+escapeHtml(p.item_type)+'</small>':"")+(p.rarity&&p.rarity!=="common"?'<small class="product-rarity-label">'+escapeHtml(({uncommon:"Không phổ biến",rare:"Hiếm",epic:"Sử thi",legendary:"Huyền thoại"})[p.rarity]||"")+'</small>':"")+(p.image_url?'<div class="detail-image-frame"><img src="'+escapeHtml(p.image_url)+'" alt="'+escapeHtml(p.name)+'"></div>':'')+'<h2>'+escapeHtml(p.name)+'</h2><p>'+escapeHtml(p.description||"Liên hệ hỗ trợ nếu cần thêm thông tin.")+'</p>'+(stock?'<small class="product-stock">'+escapeHtml(stock)+'</small>':"")+'<p class="price">'+money(p.price)+'</p><div id="detail-price-history" class="price-history"><small>Đang tải lịch sử giá thực tế…</small></div><div class="detail-actions"><button class="btn btn-primary" type="button" data-detail-add-cart="'+escapeHtml(p.id)+'">Thêm vào giỏ</button><button class="btn btn-outline" type="button" data-favorite="'+escapeHtml(p.id)+'">'+(savedProducts.has(String(p.id))?"Bỏ yêu thích":"♡ Yêu thích")+'</button></div>'+(related.length?'<div class="related-products"><h3>Sản phẩm cùng game</h3>'+related.map(x=>'<button type="button" data-detail="'+escapeHtml(x.id)+'"><span>'+escapeHtml(x.name)+'</span><b>'+money(x.price)+'</b></button>').join("")+'</div>':'');
 detailDialog.showModal();
 const host=$("detail-price-history");
 if(host){const result=supabase?await supabase.from("product_price_history").select("old_price,new_price,changed_at").eq("product_id",p.id).order("changed_at",{ascending:false}).limit(5):{data:null,error:true};
  host.innerHTML=result.error?'<small class="muted">Lịch sử giá chưa sẵn sàng.</small>':result.data?.length?'<b>Lịch sử giá thực tế</b>'+result.data.map(x=>'<small>'+new Date(x.changed_at).toLocaleDateString("vi-VN")+' · '+money(x.old_price)+' → '+money(x.new_price)+'</small>').join(""):'<small class="muted">Chưa ghi nhận lần thay đổi giá nào.</small>';
 }
}
document.addEventListener("click",e=>{const b=e.target.closest("[data-detail]");if(b){openProductDetail(b.dataset.detail);return;}if(e.target.closest(".detail-close"))detailDialog.close();const fav=e.target.closest("[data-favorite]");if(fav){const id=fav.dataset.favorite;savedProducts.has(id)?savedProducts.delete(id):savedProducts.add(id);try{localStorage.setItem(savedKey,JSON.stringify([...savedProducts]));}catch{}fav.textContent=savedProducts.has(id)?"Bỏ yêu thích":"♡ Yêu thích";renderProducts();}const buy=e.target.closest("[data-detail-buy]");if(buy){detailDialog.close();const original=[...document.querySelectorAll("[data-buy]")].find(x=>x.dataset.buy===buy.dataset.detailBuy);original?.click();}});

function refreshSearchSuggestions(){const list=document.getElementById("shop-search-suggestions");if(!list)return;const names=[...new Set(["Blox Fruits","Steal a Brainrot","Roblox","Grow a Garden",...products.map(p=>p.name)])];list.replaceChildren(...names.map(name=>{const option=document.createElement("option");option.value=name;return option;}));}


// Optional ambient cyan particles. Off by default; disabled on reduced-motion devices.
(function initAmbientParticles(){
 const canvas=$("ambient-canvas"),toggle=$("effects-toggle");if(!canvas||!toggle)return;const ctx=canvas.getContext("2d");if(!ctx){toggle.disabled=true;return;}
 const reduced=window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;let enabled=false,frame=0,last=0,particles=[];
 function resize(){const mobile=matchMedia("(max-width:650px)").matches,dpr=Math.min(devicePixelRatio||1,1.5);canvas.width=innerWidth*dpr;canvas.height=innerHeight*dpr;canvas.style.width=innerWidth+"px";canvas.style.height=innerHeight+"px";ctx.setTransform(dpr,0,0,dpr,0,0);particles=Array.from({length:mobile?5:16},()=>({x:Math.random()*innerWidth,y:Math.random()*innerHeight,vx:(Math.random()-.5)*.18,vy:(Math.random()-.5)*.18,r:1+Math.random()*1.5,a:.13+Math.random()*.2}));}
 function draw(t){if(!enabled||document.hidden){frame=0;return;}frame=requestAnimationFrame(draw);if(t-last<40)return;last=t;ctx.clearRect(0,0,innerWidth,innerHeight);for(const p of particles){p.x+=p.vx;p.y+=p.vy;if(p.x<0||p.x>innerWidth)p.vx*=-1;if(p.y<0||p.y>innerHeight)p.vy*=-1;ctx.beginPath();ctx.arc(p.x,p.y,p.r,0,Math.PI*2);ctx.fillStyle="rgba(0,255,255,"+p.a+")";ctx.fill();}}
 function set(on){enabled=!!on&&!reduced;canvas.classList.toggle("is-active",enabled);toggle.textContent="✦ Hiệu ứng nền: "+(enabled?"Bật":"Tắt");toggle.setAttribute("aria-pressed",String(enabled));try{localStorage.setItem("anbui-ambient-enabled",enabled?"1":"0")}catch{}if(enabled&&!frame)frame=requestAnimationFrame(draw);if(!enabled){cancelAnimationFrame(frame);frame=0;ctx.clearRect(0,0,innerWidth,innerHeight);}}
 resize();addEventListener("resize",resize,{passive:true});document.addEventListener("visibilitychange",()=>{if(document.hidden){cancelAnimationFrame(frame);frame=0}else if(enabled&&!frame)frame=requestAnimationFrame(draw)});
 let saved=false;try{saved=localStorage.getItem("anbui-ambient-enabled")==="1"}catch{}toggle.disabled=!!reduced;toggle.title=reduced?"Thiết bị đang bật chế độ giảm chuyển động.":"Bật/tắt hạt cyan nhẹ.";toggle.addEventListener("click",()=>set(!enabled));set(saved);
})();

