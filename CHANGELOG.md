# Nhật ký thay đổi

## 0.1.1 — 2026-12-20 (Hướng dẫn trong phần mềm)
- Hành trình hướng dẫn liền mạch qua 10 màn (Tổng quan → Cài đặt tiệm → Bảng giá in → Sản phẩm → Nhập giấy & kho → Khách hàng → Quầy in nhanh → Đơn in → Số đếm máy → Báo cáo in); nút ❓ "Từ màn này đến hết" / "Chỉ màn này"; trang Hướng dẫn xem từ đầu hoặc tiếp tục từ chỗ dừng.
- Bỏ qua màn / bước không có quyền, bộ đếm "Màn x/y · Bước a/b"; khung hướng dẫn theo màu chủ đạo. Xem docs/release-notes/v0.1.1.md.

## 0.1.0 — 2026-12-16 (bản đầu tiên của HOLO Printing)
- Dựng từ HOLO POS 2.0.2 (các mục bên dưới là lịch sử của HOLO POS, giữ để tham khảo).
- Bảng giá in theo khổ (A4/A3/A5/khổ lớn), đen trắng/màu, 1/2 mặt, loại giấy, bậc giá theo tổng số trang; gia công theo cuốn/tờ/đơn; máy in kèm chi phí mực.
- Quầy in nhanh (F1): tính giá tại quầy, thu tiền hoặc ghi nợ, trừ giấy theo số tờ kể cả tờ hỏng.
- Đơn hẹn: duyệt mẫu, chờ in, đang in, gia công, xong, giao từng phần; cọc, phụ thu gấp, chỉnh số lượng có lý do và PIN, hủy có hoàn tiền liên kết.
- Ghi sản lượng từng lần in, in lại có lý do, chi phí giấy/mực, lãi đơn; báo cáo in xuất Excel.
- Số đếm máy theo ca đối chiếu số mặt in; hạn xóa file khách sau khi giao.
- Vai trò Thợ in; đơn vị Tờ, Ram; dữ liệu mẫu tiệm in.
- Sửa lỗi kế thừa: màn kiểm kê so trạng thái `open` trong khi máy chủ dùng `draft`.

# Lịch sử HOLO POS

## 2.0.2 — 2026-12-15 (đổi tên hiển thị, hiện số phiên bản)
- Đổi tên hiển thị thành HOLO POS; giữ tên kỹ thuật. Bộ cài xóa lối tắt tên cũ, nhận ra bản cũ đang chạy.
- Số phiên bản ở cuối mỗi trang (trừ màn bán hàng).
- Đóng gói (scripts/package.mjs) chỉ xóa sản phẩm đóng gói cũ, giữ các thư mục khác trong release/.

## 2.0.1 — 2026-12-15 (tiếng Anh, tùy chỉnh giao diện, bán hàng nhanh hơn)
- Giao diện điện thoại/máy tính bảng: màn dưới 1024px (kể cả máy tính bảng, điện thoại xoay ngang) dùng bố cục điện thoại; giỏ hàng dạng thẻ, thanh tổng tiền + Thanh toán dính đáy; hộp thoại luôn vừa màn hình, nút Lưu/Hoàn tất luôn thấy; bỏ gợi ý phím tắt trên điện thoại.
- Sửa lỗi thỉnh thoảng báo "Đơn đã thay đổi ở nơi khác" khi bấm Hoàn tất (bản đơn cũ ghi đè bản mới). Khi đơn bị máy khác sửa lúc đang thanh toán: tự cập nhật tổng tiền, bấm Hoàn tất lại là bán được.
- Sửa lỗi `crypto.randomUUID is not a function` khi mở bằng `http://` qua IP mạng LAN.
- Ngôn ngữ giao diện **Tiếng Việt / English** (mặc định Tiếng Việt), chọn bằng nút cờ ở góc trên bên phải (cả trang đăng nhập), lưu theo từng máy. Bản dịch viết sẵn trong mã nguồn (`packages/shared/src/i18n`), không gọi dịch vụ ngoài. Thông báo lỗi, file Excel/CSV xuất ra, mẫu nhập sản phẩm (nhận cả tiêu đề cột tiếng Việt lẫn tiếng Anh), trang in tem và hóa đơn theo ngôn ngữ đang chọn; dữ liệu cửa hàng (tên hàng, tên khách…) giữ nguyên.
- Cài đặt > **Giao diện**: chọn màu chủ đạo (8 màu), **màu nền menu** (7 màu: than đen, theo màu chủ đạo, xanh đêm, tím than, xanh rêu, nâu cà phê, đỏ đô), công tắc **Chế độ tối** và **Giao diện ngang** (mặc định bật: menu là thanh ngang trên cùng với các nhóm thả xuống, trên máy tính; tắt đi để về cột menu bên trái); áp dụng ngay, lưu riêng trên từng máy. Hóa đơn in ra vẫn nền trắng. Nút chọn ngôn ngữ có cờ đặt ở góc trên bên phải.
- Màn bán hàng: chọn khách ngay trong thẻ khách hàng (bấm hoặc F4, gõ tên/số điện thoại/mã, ↑↓ Enter), thêm khách mới ngay tại chỗ, nút × để về khách lẻ; không còn hộp thoại chọn khách. Gõ nhanh số điện thoại không bị hiểu nhầm là quét mã vạch.
- Launcher: thêm mục khay **Mở bằng trình duyệt** và **Sao chép địa chỉ**.

## 2.0.0 — 2026-12-15 (chế độ máy chủ + giao diện điện thoại)
- Chế độ máy chủ (`PR_MODE=server`): cài lên VPS bằng Docker + Caddy (HTTPS tự động), truy cập qua Internet bằng trình duyệt. Script cài một lệnh `deploy/install.sh`; image `ghcr.io/sondv18/holo_printing`.
- Bảo mật khi mở ra Internet: tên miền được phép, cookie Secure + HSTS, mã khởi tạo cửa hàng lần đầu, khóa tạm đăng nhập sai theo IP, nhật ký đăng nhập thành công/thất bại kèm IP, tắt API launcher.
- Giao diện điện thoại: thanh trên + menu trượt, thanh điều hướng dưới (Tổng quan, Đơn bán, Tồn kho, Báo cáo), bảng hiển thị dạng thẻ, ô số liệu 2–3 cột. Cài lên màn hình chính như ứng dụng (PWA).
- Sao lưu ngoài trên máy chủ cấu hình cố định (`PR_EXTERNAL_BACKUP_DIR`).
- Bản cài Windows vẫn chạy như 1.x; nâng cấp giữ nguyên dữ liệu.

## 1.0.0 — 2026-12-15 (bản ổn định: chạy trên một máy)
- Đóng gói bản 0.1.0 thành bản ổn định 1.x. Dòng 1.x chỉ sửa lỗi, phát triển tiếp trên nhánh `release/1.x`.
- CI tự tạo GitHub Release (bộ cài + bản portable) khi đẩy tag `v*`.

## 0.1.0 — 2026-12-14 (bản đầu tiên)
- Bán hàng nhiều đơn tạm, quét mã vạch, tìm không dấu, phím tắt, đơn vị quy đổi, bán số lẻ.
- Thanh toán tiền mặt/chuyển khoản VietQR/thẻ/kết hợp/ghi nợ; ca làm việc bắt buộc.
- Phân quyền 3 vai trò, hạn mức giảm giá, duyệt bằng PIN.
- Kho: nhập hàng, giá vốn bình quân, kiểm kê, xuất hủy, thẻ kho; nhập sản phẩm từ Excel.
- Công nợ khách hàng, báo cáo, xuất Excel/CSV.
- In hóa đơn 58/80mm, in tem mã vạch; sao lưu tự động/mã hóa/khôi phục.
- Launcher C# khay hệ thống, bộ cài NSIS theo người dùng, bản portable.
