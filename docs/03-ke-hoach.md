# 03 · Kế hoạch xây dựng — HOLO Printing

Nguyên tắc:
- **Dựng từ khuôn HOLO POS** (`D:/ai_code/pos_local`). Giữ đăng nhập, phân quyền, duyệt bằng PIN, i18n,
  giao diện sáng và tối, launcher Windows, bộ cài, Docker, CI, kho, ca, khách hàng, công nợ và sao lưu.
  Thêm phần tiệm in: bảng giá theo trang và khổ, gia công, đơn in, sản xuất, số đếm máy.
- **Mỗi giai đoạn kết thúc bằng một bản dùng được.**
- Quy tắc nghiệp vụ lấy theo mã trong `02-dac-ta.md`. Test đặt tên theo mã, ví dụ `BR-11: không đủ giấy thì chặn ghi sản lượng`.
- Giấy phép và miễn trừ theo khuôn (mục 9 của `KHUON-DU-AN.md`): `MIEN-TRU-TRACH-NHIEM.md`,
  `DIEU-KHOAN-BO-SUNG.md`, `SECURITY.md`, và ô đồng ý ở màn Thiết lập lần đầu.

## Tên

| | Giá trị |
|---|---|
| Tên hiển thị | HOLO Printing |
| Tên kỹ thuật (exe, thư mục dữ liệu, registry, mutex) | `PrintingHoloAI` |
| Repo | GitHub `sondv18/holo_printing` (thư mục máy `D:/ai_code/holo_printing`) |
| Thư mục dữ liệu Windows | `%LOCALAPPDATA%\PrintingHoloAI\data` |
| Tiền tố biến môi trường | `PR_` (ví dụ `PR_DATA_DIR`, `PR_WEB_DIR`, `PR_PORT`, `PR_MODE`) |
| Khóa localStorage | `pr.` (ví dụ `pr.lang`, `pr.printSlip`) |
| Cookie phiên | `prsid` |
| Gói | `@printing/shared`, `@printing/web`, `@printing/server` |
| Cổng mặc định | 48230 |
| Ảnh Docker | `ghcr.io/sondv18/holo_printing` |

> Sau khi đã phát hành thì **không đổi tên kỹ thuật** (thư mục dữ liệu, exe, registry), vì máy đã cài sẽ
> mất dữ liệu. Chỉ đổi tên hiển thị.

## Giai đoạn 0 — Dựng khung (đã xong)

- Sao chép HOLO POS và đổi tên theo bảng trên. Phiên bản 0.1.0 ở cả 4 `package.json`.
- Sửa lỗi kế thừa: màn kiểm kê so trạng thái `'open'` trong khi máy chủ dùng `'draft'`.
- Thêm vai trò **Thợ in** (`operator`), các quyền `print.*`, đơn vị Tờ và Ram.

**Xong khi:** typecheck, lint, test và build đều qua; đăng nhập được.

## Giai đoạn 1 — Bản 0.1 (đã xong)

| STT | Màn hình | Đường dẫn | Ghi chú |
|---|---|---|---|
| 1 | In nhanh tại quầy | `/quick` | F1; tính giá ngay; thu tiền / ghi nợ; in phiếu tùy chọn (BR-15) |
| 2 | Đơn in | `/print-orders` | lọc trạng thái / loại / gấp / quá hẹn / ngày; tạo đơn hẹn; xuất Excel |
| 3 | Chi tiết đơn | `/print-orders/:id` | duyệt mẫu, ghi in, in lại, chỉnh SL, cọc, thu, ghi nợ, giao, hủy, lịch sử |
| 4 | Bảng giá in | `/print-pricing` | quy tắc + bậc giá, gia công, máy in, cài đặt (phụ thu gấp, hạn lưu file, sai số đếm) |
| 5 | Số đếm máy | `/counters` | ghi đầu / cuối ca, đối chiếu mặt in (BR-22/23) |
| 6 | Báo cáo in | `/print-report` | sản lượng máy, chi phí, lãi đơn, Excel (BR-26) |
| 7 | Phiếu in | `/print/job/:id` | phiếu hẹn / phiếu thu cho khách |
| 8 | Tổng quan | `/` | đơn đang làm, đơn quá hẹn, file cần xóa, giấy sắp hết |
| 9 | Ca làm việc | `/shifts` | tiền in theo hình thức cộng vào đối soát |

Ngoài ra giữ các màn của HOLO POS: Bán văn phòng phẩm, hàng hóa, nhập hàng, kiểm kê, khách hàng và công nợ,
báo cáo bán hàng, người dùng, cài đặt, sao lưu.

**Xong khi:**
- Một ngày của tiệm chạy trọn:
  - in lấy ngay thu tiền mặt;
  - đơn hẹn cho trường học: duyệt mẫu → in hai lần có tờ hỏng → gia công → xong → ghi nợ → giao;
  - ghi số đếm máy cuối ca và đối chiếu.
- Tồn giấy giảm đúng số tờ, công nợ khách tăng đúng số tiền.
- Có `tests/printing.test.ts` đặt tên theo mã BR.
- `TZ=UTC pnpm test` qua.

## Giai đoạn 2 — Bản 0.2

1. Đính kèm file khách vào đơn (lưu có thời hạn, tự xóa khi quá hạn), xem trước PDF.
2. Phiếu báo giá in hoặc gửi khách; báo giá chuyển thành đơn.
3. Bảng giá riêng theo khách hoặc nhóm khách; hợp đồng in định kỳ cho trường học.
4. Hàng đợi theo máy, phân việc cho thợ in, thời gian in dự kiến.
5. Gia công trừ vật tư (lò xo, màng cán) và tính giá vốn gia công.
6. Bảng kê công nợ theo tháng cho khách doanh nghiệp, in đối chiếu nợ.

## Giai đoạn 3 — Bản 1.0

- Khách gửi file và theo dõi đơn qua đường dẫn riêng; nhiều chi nhánh (bản VPS).
- Hướng dẫn sử dụng, video giới thiệu; dữ liệu mẫu và nút xóa.
- Kiểm thử ở tiệm thật ít nhất một tuần; phát hành `v1.0.0`: Setup.exe, portable.zip, Docker, `install.sh`.
