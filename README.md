# Hệ thống quản lý lâm nghiệp trực tuyến – Ban Quản lý rừng phòng hộ Xuân Lộc

Website: https://www.bqlrphxuanloc.site

## Các phân hệ
- `menu.html`: Trang chủ và điều hướng.
- `admin.html`: Quản trị tài khoản, nguồn dữ liệu và thông báo.
- `quanly-qlbvr.html`: Quản lý vi phạm bảo vệ rừng.
- `quanly-datdai-lamba.html`: Quản lý đất đai, lâm bạ và hợp đồng.
- `quanly-nhao-lampart.html`: Quản lý nhà ở.
- `quanly-mocgioi.html`: Quản lý mốc giới.
- `quanly-trongrung.html`: Quản lý trồng và chăm sóc rừng.
- `quanly-pcccr.html`: Phòng cháy, chữa cháy rừng.
- `quanly-nhiemvu-gantt.html`: Theo dõi nhiệm vụ.
- `quanly-tonghop-duongdan.html`: Tổng hợp đường dẫn.
- `quanly-pdf.html`: Công cụ PDF.
- Nhóm tiện ích: `tienich-thongbao.html`, `tienich-phapluat.html`, `tienich-congcu.html`, `tienich-lamnghiep.html`, `tienich-bando.html`.

## Tài nguyên dùng chung
- `theme.css`: Giao diện dùng chung.
- `favicon-bqlrph.png`, `logo-bqlrph.png`, `banner-bqlrph.png`: Hình ảnh nhận diện.
- `lamba_dn_web.geojson`: Dữ liệu bản đồ lâm bạ.
- `BQLRPH-Auth-AppsScript-v4.gs`: Mã Google Apps Script cho xác thực, đồng bộ nguồn Sheet, thông báo và nhật ký.

## Triển khai
GitHub Pages sử dụng `index.html` làm trang vào hệ thống. Các phân hệ được điều hướng từ `menu.html`.

Khi cập nhật Apps Script, xem hướng dẫn tại `HUONG-DAN-TUNG-BUOC.md`. Sao lưu Google Sheet và cập nhật bằng **Manage deployments → Edit → New version** để giữ nguyên URL Web App đang sử dụng.

## Lưu ý
Không đưa mật khẩu quản trị, token hoặc thông tin xác thực thật vào mã nguồn công khai.
