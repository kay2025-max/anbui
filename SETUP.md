# ANBUI Roblox Store — triển khai

## Hiện trạng
Frontend HTML/CSS/JS sử dụng Supabase Auth + Database. Các chức năng ví, tạo yêu cầu nạp và đặt đơn cần Supabase. Chưa có nhà cung cấp webhook ngân hàng nào được cấu hình, vì vậy không được quảng cáo nạp tự động cho tới khi hoàn tất phần tích hợp bên dưới.

## 1. Tạo Supabase
1. Tạo project tại https://supabase.com/.
2. Vào SQL Editor, chạy toàn bộ `supabase/schema.sql`.
3. Tạo bản sao `config.example.js` tên `config.js`; điền Project URL và publishable/anon key.
4. Không bao giờ đưa service_role key hoặc BANK_WEBHOOK_SECRET vào `config.js`, HTML, hoặc GitHub.
5. Authentication → URL Configuration: thêm URL website vào Site URL và Redirect URLs.
6. Authentication → Providers: bật Email và Google. Cấu hình Google OAuth Client ID/Secret trong Supabase theo hướng dẫn Supabase; thêm callback URL Supabase vào Google Cloud Console.
7. Tạo tài khoản shop của bạn, sau đó chạy SQL: `update public.profiles set role='admin' where email='EMAIL_CUA_BAN';`.

## 2. Nạp ngân hàng tự động
1. Chọn nhà cung cấp có webhook chuyển khoản (ví dụ SePay) và tạo webhook trỏ tới:
   `https://PROJECT_REF.supabase.co/functions/v1/bank-webhook`.
2. Deploy Edge Function `bank-webhook`.
3. Đặt secrets trong Supabase Edge Functions: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BANK_WEBHOOK_SECRET`.
4. Cấu hình nhà cung cấp gửi mã HTTP Authorization Bearer đúng secret. Kiểm tra và điều chỉnh phần ánh xạ payload trong function theo tài liệu webhook chính thức của nhà cung cấp.
5. Chỉ bật nhận tiền thật sau khi kiểm thử giao dịch trùng lặp, sai số tiền, sai nội dung và webhook giả mạo. Với nhà cung cấp dùng chữ ký HMAC thay vì bearer token, thay logic xác thực bằng xác minh chữ ký theo tài liệu của họ.

## 3. Hosting
Có thể deploy static site lên hosting hỗ trợ HTML/JS (ví dụ Cloudflare Pages, Netlify hoặc hosting riêng). Đặt thư mục gốc là repository root. Tạo file `config.js` bằng biến môi trường/build step của hosting; không commit key bí mật. Nếu host không hỗ trợ file runtime config, thêm bước build để sinh config.js từ biến môi trường public.

## 4. Những việc còn cần cấu hình trước khi mở shop
- Thông tin thật về sản phẩm, gói Robux, dịch vụ cày thuê và giá.
- Nhà cung cấp webhook ngân hàng + payload chính thức.
- Tài khoản Google OAuth và URL tên miền.
- Quy trình xử lý đơn, hoàn tiền và hỗ trợ khách hàng.
- Cần cấu hình Supabase Auth, Storage bucket avatars, nhà cung cấp nạp tiền và các Edge Function theo hướng dẫn ở trên.

## 4. Các tính năng giao diện và admin hiện có
- Sảnh game Blox Fruits, Steal a Brainrot, Roblox và Grow a Garden; lọc/sắp xếp sản phẩm, game gần đây, Spotlight và chế độ tập trung.
- Xem nhanh sản phẩm, sản phẩm cùng game, ảnh phóng to, yêu thích, giỏ hàng nhiều món, mua lại và biên nhận đơn.
- Hồ sơ thành viên, cấp bậc/huy hiệu dựa trên số đơn hoàn thành, lịch sử đơn/nạp và trung tâm hỗ trợ dạng ticket.
- Admin có quản lý sản phẩm, kho acc, sao chép sản phẩm, chỉnh sửa hàng loạt, cảnh báo kho thấp, báo cáo lợi nhuận khi có giá vốn, nhật ký thay đổi, hộp thư hỗ trợ và chỉnh nội dung/trạng thái shop.
- Giỏ hàng và danh sách yêu thích hiện được lưu trên trình duyệt hiện tại. Chúng chưa đồng bộ giữa nhiều thiết bị.
- Chat realtime, thông báo push/email khi nhập lại hàng, kéo-thả bố cục trang chủ, lịch sale tự động và biến thể gói dịch vụ nhiều cấp cần tích hợp backend/nhà cung cấp riêng trước khi bật. Không hiển thị chức năng này như đã hoạt động.

## 5. Migration bổ sung cho đợt nâng cấp 24/12
Chỉ chạy sau schema.sql và các migration hiện có của ANBUI, đặc biệt cần có is_anbui_admin(), bảng coupons và account_inventory.

Chạy lần lượt trong Supabase → SQL Editor:
1. supabase/migrations/20261224_cart_game_spotlight_profit.sql
2. supabase/migrations/20261224_support_and_audit.sql
3. supabase/migrations/20261224_store_settings_and_price_history.sql

Sau khi chạy:
- Giỏ hàng nhiều sản phẩm dùng RPC place_cart_order; trừ ví, tạo các đơn con và xuất kho acc trong cùng một transaction. Acc không được công khai username/mật khẩu khi chỉ xem tồn kho.
- Game được gắn vào từng sản phẩm trong admin. Sản phẩm hiện có thuộc nhóm item/dịch vụ được gán mặc định Blox Fruits; hãy chỉnh lại Game cho các mặt hàng khác.
- Nhập giá vốn để xem lợi nhuận. Giá vốn chỉ được snapshot trên đơn mới; đơn lịch sử không có dữ liệu sẽ hiển thị “Chưa có giá vốn”.
- Hộp thư hỗ trợ cần migration số 2; nhật ký sản phẩm và lịch sử giá ghi từ lúc trigger được cài đặt, không tạo lại lịch sử cũ.
- Chế độ bảo trì được kiểm tra ở database và chặn đơn mới; admin vẫn truy cập được để quản lý.
- Giỏ hàng/yêu thích được giữ trên cùng trình duyệt, không phải đồng bộ tài khoản đa thiết bị.

## 6. An toàn vận hành
- Không yêu cầu hoặc lưu mật khẩu Roblox của khách.
- Không dùng LocalStorage để lưu phiên đăng nhập hay số dư; Supabase Auth quản lý phiên.
- Không sửa số dư trực tiếp từ trình duyệt.
- Gán quyền admin bằng SQL an toàn, không cho phép khách tự đổi role.
- Không xem giao diện demo là bằng chứng thanh toán thật.


## 3. Nạp thẻ cào TSR (NapTheSieuRe)
1. Chạy migration `supabase/migrations/20261220_tsr_card_topups.sql` trong Supabase SQL Editor sau khi đã chạy `supabase/schema.sql`.
2. Đặt Edge Function secrets (không commit vào GitHub, không gửi qua chat):
   - `TSR_PARTNER_ID` = Partner ID của Merchant.
   - `TSR_PARTNER_KEY` = Partner Key (bí mật).
   - `TSR_API_URL` = `https://napthesieure.vn/chargingws/v2`.
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` = thông tin project tương ứng. Supabase thường đã cung cấp hai biến đầu/cuối hệ thống; xác nhận trong Edge Function Secrets.
3. Deploy hai Edge Functions: `tsr-submit` và `tsr-callback`. Ví dụ dùng Supabase CLI:
   ```bash
   supabase functions deploy tsr-submit
   supabase functions deploy tsr-callback --no-verify-jwt
   ```
   File `supabase/config.toml` cũng đặt `verify_jwt=false` riêng cho callback. Callback công khai nhưng chỉ xử lý dữ liệu có chữ ký MD5 hợp lệ.
4. Trong Merchant TSR, đặt Callback URL (GET) là:
   `https://rmeaxqlxldwkojxlyxmf.supabase.co/functions/v1/tsr-callback`
5. Chỉ bật API sau khi TSR kích hoạt Merchant và đã thử callback thực tế. Function không lưu PIN/serial thẻ; chỉ lưu mã yêu cầu, nhà mạng, mệnh giá khai báo, trạng thái và số tiền thực nhận. Cộng ví được thực hiện trong transaction có khóa hàng và chỉ một lần cho mỗi request_id.
6. Trước khi mở nạp thật, xác nhận với TSR rằng callback sử dụng `callback_sign = md5(partner_key + code + serial)`, có trường `request_id`, `status`, và trường số tiền thực nhận (`receive_amount` / `amount` / `value`). Nếu payload thực tế khác tài liệu, cần điều chỉnh mapping trước khi bật.
