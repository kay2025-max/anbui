-- ANBUI: cấp quyền quản trị cho email admin đã đăng ký.
-- Chạy sau khi email nguyentrathaomy12344321@gmail.com đã tạo tài khoản trên website.
update public.profiles
set role = 'admin'
where lower(email) = lower('nguyentrathaomy12344321@gmail.com');

-- Kiểm tra kết quả:
select email, role
from public.profiles
where lower(email) = lower('nguyentrathaomy12344321@gmail.com');
