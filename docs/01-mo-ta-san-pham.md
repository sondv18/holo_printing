# 01 · Mô tả sản phẩm — HOLO Printing

**HOLO Printing** là phần mềm quản lý tiệm in, photocopy. Nó theo việc từ lúc khách đưa file hoặc tài liệu,
qua báo giá, cọc, duyệt mẫu, in, gia công (đóng gáy, cán màng, cắt, bế, đóng cuốn) và giao từng phần,
tới thu tiền hoặc ghi nợ. Kèm theo là bán văn phòng phẩm tại quầy, kho giấy và vật tư, ca làm việc và
số đếm máy photocopy.

Phần mềm hướng đến **tiệm photocopy gần trường học, tiệm in nhanh, in ấn văn phòng** và các tiệm in nhỏ
có khách quen là trường học, cơ quan, công ty.

Phần mềm thuộc bộ sản phẩm HOLO và được dựng từ khuôn HOLO POS (`pos_local`). Nó chạy **offline trên một
máy Windows** hoặc **trên VPS**, khi đó nhiều máy và điện thoại dùng chung qua mạng. Giao diện có tiếng
Việt và tiếng Anh, chế độ sáng và tối. Mã nguồn mở theo giấy phép GPL-3.0-or-later.

## Khác biệt cốt lõi so với cửa hàng bán lẻ (HOLO POS)

| Nghiệp vụ | Cửa hàng bán lẻ | Tiệm in |
|---|---|---|
| Đơn vị bán | Mặt hàng có mã | **Dòng in**: khổ, số trang, số bản, màu, 1 hoặc 2 mặt, loại giấy |
| Giá | Giá lẻ / sỉ cố định | **Bảng giá theo bậc số trang**, cộng **gia công** và **phụ thu gấp** |
| Trừ kho | Theo số lượng bán | Theo **số tờ in thực tế, kể cả tờ hỏng** |
| Đơn hàng | Trả ngay | **In lấy ngay** hoặc **đơn hẹn**: duyệt mẫu, in, gia công, giao từng phần |
| Kiểm soát | Tiền trong ca | Tiền trong ca **và số đếm máy** đối chiếu với số mặt in đã ghi |
| Khách nợ | Ít | **Trường học, cơ quan trả cuối tháng**, có hạn mức nợ |
| Dữ liệu khách | Không có | **File khách** cần xóa sau một thời hạn |

## Bốn lõi nghiệp vụ

1. **Bảng giá & báo giá:** quy tắc giá theo khổ (A4, A3, A5, khổ lớn), màu (đen trắng, màu), số mặt và
   loại giấy. Mỗi quy tắc có các bậc giá theo tổng số trang. Gia công tính theo đơn, theo cuốn, theo tờ
   hoặc theo trang. Máy chủ luôn tự tính lại giá và không tin số tiền do giao diện gửi lên.
2. **Đơn in:** có hai loại.
   - **In lấy ngay** (`IN-…`): tính giá tại quầy, thu tiền hoặc ghi nợ, ghi sản lượng và trừ giấy trong
     một lần bấm.
   - **Đơn hẹn** (`DH-…`): đi qua các trạng thái Đã nhận file → Chờ duyệt mẫu → Chờ in → Đang in →
     Gia công → Xong → Đã giao. Đơn có thể bị hủy.
3. **Sản xuất:** ghi sản lượng theo từng lần in (số bản, tờ đạt, tờ hỏng, máy in). Mỗi lần ghi trừ giấy,
   tính chi phí giấy và mực, và cộng số mặt in. In lại phải ghi lý do.
4. **Tiền & giao:** cọc, thu tiền, ghi nợ, giao từng phần. Lần giao cuối cần đã thu đủ. Hủy đơn có hoàn
   tiền bằng phiếu hoàn liên kết và giảm nợ bằng bút toán đảo.

Các phần giữ từ HOLO POS vẫn dùng được: bán văn phòng phẩm tại quầy, khách hàng và công nợ, nhập hàng,
kiểm kê, xuất hủy, ca làm việc, sao lưu, phân quyền, duyệt bằng PIN quản lý.

## Phạm vi theo giai đoạn

- **Bản 0.1 (Giai đoạn 1):**
  - bảng giá theo bậc, gia công, máy in;
  - in lấy ngay, đơn hẹn có duyệt mẫu, ghi sản lượng và in lại;
  - trừ giấy kể cả tờ hỏng, cọc và giao từng phần, ghi nợ khách quen;
  - phụ thu gấp, hạn lưu file khách;
  - số đếm máy theo ca đối chiếu với số mặt in đã ghi;
  - báo cáo sản lượng, chi phí, lãi đơn, xuất Excel;
  - vai trò Thợ in.
- **Giai đoạn 2:** đính kèm và lưu file khách ngay trong phần mềm (hiện chỉ ghi tên hoặc nơi lưu file),
  phiếu báo giá in và gửi cho khách, bảng giá riêng theo khách, nhiều máy và hàng đợi theo máy,
  chi phí gia công theo vật tư.
- **Giai đoạn 3:** khách gửi file và theo dõi đơn qua đường dẫn, nhiều chi nhánh trên bản VPS.

Xem chi tiết đặc tả ở [02-dac-ta.md](02-dac-ta.md) và kế hoạch ở [03-ke-hoach.md](03-ke-hoach.md).
