# 02 · Đặc tả nghiệp vụ và kỹ thuật — HOLO Printing

Quy ước chung:
- Tiền lưu bằng **số nguyên đồng**.
- Thời gian lưu bằng **mili-giây UTC**. Ngày làm việc tính theo múi giờ của tiệm và dùng để cấp mã đơn trong ngày.
- Số lượng tồn kho lưu theo **milli**: 1 tờ = 1000.
- Tồn kho chỉ thay đổi qua `postMovement`, ghi trong một giao dịch (`tx`) có kèm nhật ký (audit).

Giữ nguyên các nguyên tắc từ HOLO POS:
- giá được **chốt** vào đơn khi tạo;
- máy chủ luôn tự tính lại tiền;
- chống gửi trùng bằng `Idempotency-Key`;
- 428 `APPROVAL_REQUIRED` thì giao diện hỏi PIN quản lý rồi gửi lại kèm `X-Approval-Token`;
- mọi sửa, hủy, giảm giá đều ghi người làm, thời điểm và lý do.

Quy tắc nghiệp vụ có mã **BR-xx**. Test trong `tests/printing.test.ts` được đặt tên theo đúng mã này.

---

## 1. Bảng giá in (`print_price_rules`)

Mỗi quy tắc gồm: `code`, `name`, khổ (`A5`, `A4`, `A3`, `LARGE` là khổ lớn), màu (`bw` đen trắng, `color` màu),
số mặt (1 hoặc 2), loại giấy (`paper_variant_id`, tức mặt hàng giấy trong kho, có thể để trống),
các bậc giá (`tiers_json`) và cờ đang dùng (`active`).

Mỗi bậc giá có dạng `{ minPages, unitPriceMinor }`. Bậc đầu tiên phải bắt đầu từ 1 trang.

- **BR-01 · Tiền một dòng in:** tiền = giá bậc × số trang × số bản. Giá tính trên mỗi **mặt in**.
- **BR-02 · Chọn bậc giá:** bậc được chọn theo **tổng số trang của dòng** (trang × bản). Giá của bậc đó
  áp cho **toàn bộ** số trang của dòng, không chia lũy tiến.
- **BR-03 · Số tờ giấy:** số tờ = làm tròn lên (trang ÷ số mặt) × số bản. In hai mặt mà số trang lẻ thì
  trang cuối vẫn tốn nguyên một tờ.

Khi nhập dòng in, giao diện tìm quy tắc khớp khổ, màu, số mặt và giấy, rồi tính giá ngay tại quầy bằng
cùng hàm dùng chung `calcPrintLine`. Máy chủ tính lại khi lưu.

## 2. Gia công (`print_finishings`)

Gia công gồm `code` (BG###), tên, đơn giá, cách tính và chi phí. Ví dụ: đóng gáy lò xo, cán màng, cắt, bế, đóng cuốn.

Có ba cách tính:
- `per_copy`: theo cuốn hoặc theo bản;
- `per_sheet`: theo tờ;
- `per_job`: theo đơn.

- **BR-04 · Số lượng gia công mặc định:**
  - `per_copy` lấy số bản của dòng;
  - `per_sheet` lấy số tờ;
  - `per_job` là 1.

  Người bán được sửa số lượng này.

## 3. Phụ thu gấp, giảm giá

- **BR-05 · Phụ thu gấp:** đơn gấp cộng phụ thu theo cài đặt `rushSurchargeBp`, tính theo phần vạn và làm
  tròn đến đồng. Chỉ được đổi cờ gấp trước khi bắt đầu in.
- **BR-06 · Giảm giá:** giảm giá phải có lý do. Mỗi vai trò có hạn mức giảm (Thợ in là 0). Vượt hạn mức
  thì cần quyền `print.adjust` hoặc PIN quản lý.
- **BR-07 · Chốt giá:** giá, bậc và gia công được chốt vào đơn khi tạo. Đổi bảng giá sau đó không làm thay
  đổi đơn cũ.

## 4. Đơn in (`print_orders`, `print_order_items`, `print_order_finishings`)

Đơn có hai loại (`kind`):
- `walkin`, mã `IN-yyyyMMdd-NNNN`: in lấy ngay;
- `scheduled`, mã `DH-yyyyMMdd-NNNN`: đơn hẹn.

Mỗi đơn có: khách (có thể để trống), người liên hệ, hẹn trả (`due_at`), người phụ trách, cờ gấp,
cờ cần duyệt mẫu, tên hoặc nơi lưu file khách (`file_ref`), các khoản tiền và ghi chú.

Mỗi dòng in theo dõi **số lượng theo trạng thái** gồm số bản đặt, `printed_copies` (đã in) và
`delivered_copies` (đã giao). Không dùng một trạng thái chung cho cả dòng.

- **BR-08 · Luồng trạng thái:** Đã nhận file → Chờ duyệt mẫu hoặc Chờ in; Chờ duyệt mẫu → Chờ in;
  Chờ in → Đang in; Đang in → Gia công hoặc Xong; Gia công → Xong. Giao và hủy dùng thao tác riêng.
  Chuyển sai luồng trả lỗi `BAD_TRANSITION`.
- **BR-09 · Duyệt mẫu:** đơn cần duyệt mẫu thì không vào in khi chưa duyệt (lỗi `PROOF_REQUIRED`). Lúc duyệt
  phải ghi tên người duyệt bên khách.
- **BR-14 · Chỉnh số lượng:** phải có lý do. Từ lúc Chờ in trở đi thì cần quyền `print.adjust` hoặc PIN
  quản lý. Bậc giá được tính lại theo số lượng mới, và không được chỉnh thấp hơn số bản đã in.
- **BR-15 · In lấy ngay:**
  - cần có ca đang mở;
  - tổng tiền thu cộng tiền ghi nợ phải bằng đúng tổng đơn;
  - một lần bấm sẽ tạo đơn, ghi sản lượng, trừ giấy và chuyển đơn thẳng sang Đã giao.

## 5. Sản xuất (`print_runs`)

Mỗi lần ghi sản lượng gồm: dòng in, máy, loại (`print` in hoặc `reprint` in lại), số bản, số tờ đạt,
số tờ hỏng, số mặt in, chi phí giấy, chi phí mực và ca.

- **BR-10 · Ghi sản lượng:**
  - lần ghi đầu tiên chuyển đơn từ Chờ in sang Đang in;
  - không được in vượt số bản đặt (`OVER_PRINT`), trừ khi in lại;
  - đơn chỉ chuyển sang Xong khi mọi dòng đã in đủ (`NOT_FULLY_PRINTED`).
- **BR-11 · Trừ giấy:**
  - tờ đạt trừ kho bằng phiếu `print_use`, tờ hỏng trừ bằng phiếu `print_waste`;
  - không đủ giấy thì chặn (`INSUFFICIENT_STOCK`), trừ khi cài đặt cho phép âm kho;
  - chi phí giấy tính theo giá vốn bình quân.
- **BR-12 · Mặt in và mực:**
  - số mặt in = trang × bản + tờ hỏng × số mặt;
  - chi phí mực = số mặt in × chi phí mực của máy (đen trắng hoặc màu);
  - máy đen trắng không nhận dòng in màu (`MACHINE_NO_COLOR`).
- **BR-13 · In lại:** in lại phải có lý do. Số tờ của lần in lại được tính là hao hụt và không cộng vào số
  bản đã in.

## 6. Tiền và giao hàng (`print_payments`, `print_deliveries`)

- **BR-16 · Cọc và thu tiền:**
  - phiếu thu có các loại `deposit` (cọc), `payment` (thu) và `refund` (hoàn, số tiền âm);
  - thu vượt số còn phải trả thì bị chặn (`OVERPAY`);
  - tiền mặt thu được cộng vào ca đang mở.
- **BR-17 · Ghi nợ khách quen:**
  - ghi phần còn lại vào công nợ khách (`addLedger` loại `sale_debt`);
  - vượt hạn mức nợ thì cần quyền `debt.override_limit` hoặc PIN quản lý.
- **BR-18 · Giao từng phần:** mỗi lần giao ghi số bản theo từng dòng và tên người nhận. Không được giao
  vượt số bản đã in (`OVER_DELIVER`).
- **BR-19 · Lần giao cuối:** lần giao cuối cần số còn phải trả bằng 0 (`PAYMENT_REQUIRED`). Khi đó đơn
  chuyển sang Đã giao.
- **BR-20 · Hủy đơn:**
  - phải có lý do;
  - từ lúc đã in trở đi thì cần quyền `print.adjust`;
  - tiền đã thu được hoàn bằng phiếu hoàn liên kết theo từng hình thức;
  - khoản đã ghi nợ được giảm bằng bút toán `void_reversal`;
  - giấy đã in **không hoàn kho**, vì đã dùng thật.

## 7. File khách

- **BR-21 · Hạn lưu file:**
  - khi giao xong, đơn có hạn xóa file là lúc giao + `fileRetentionDays` (mặc định 30 ngày);
  - đơn quá hạn vào danh sách "File khách cần xóa" ở Tổng quan;
  - nhân viên xóa file ở nơi lưu thật rồi bấm "Đã xóa file khách" để ghi lại.
  - Bản 0.1 không lưu nội dung file trong phần mềm.

## 8. Số đếm máy (`print_machines`, `machine_counters`)

Mỗi máy có: `code` (M##), tên, có in màu hay không, chi phí mực đen trắng và màu cho mỗi mặt in.

- **BR-22 · Ghi số đếm:**
  - mỗi ca, mỗi máy ghi số đầu ca và số cuối ca;
  - số cuối ca không được nhỏ hơn số đầu ca;
  - nếu không ghi số đầu ca thì lấy số cuối ca của ca trước;
  - ghi lại một số đã có thì phải kèm ghi chú.
- **BR-23 · Đối chiếu:**
  - số mặt theo máy đếm = số cuối ca − số đầu ca, đem so với số mặt in đã ghi trong ca;
  - lệch quá `counterToleranceImpressions` thì cảnh báo;
  - lệch nhiều có thể là in không ghi đơn, hoặc ghi đơn mà không thu tiền.

## 9. Kiểm soát chung

- **BR-24 · Chống gửi trùng:** tạo đơn, in lấy ngay, thu tiền và ghi nợ đều nhận `Idempotency-Key`.
  Gửi lại cùng khóa thì máy chủ trả kết quả cũ và không tạo bản ghi mới.
- **BR-25 · Phân quyền:**

| Quyền | Chủ | Quản lý | Thu ngân | Thợ in |
|---|---|---|---|---|
| `print.create`: tạo đơn, in lấy ngay, thu tiền | ✓ | ✓ | ✓ | |
| `print.produce`: ghi sản lượng, chuyển trạng thái | ✓ | ✓ | ✓ | ✓ |
| `print.counter`: ghi số đếm máy | ✓ | ✓ | ✓ | ✓ |
| `print.adjust`: chỉnh sau duyệt, hủy đơn đã in, giảm giá vượt hạn mức | ✓ | ✓ | PIN | |
| `print.pricing`: sửa bảng giá, gia công, máy, cài đặt | ✓ | ✓ | | |

- **BR-26 · Báo cáo:** báo cáo sản lượng theo máy (mặt in, tờ hỏng), chi phí giấy và mực, lãi từng đơn
  (doanh thu trừ chi phí giấy, mực, gia công), lọc theo khoảng ngày. Xuất Excel 3 trang tính. Danh sách
  đơn cũng xuất được Excel.
- **BR-27 · Dữ liệu mẫu:** dữ liệu mẫu có giấy A4, A3, A5, couché, 8 quy tắc giá, 5 gia công, 2 máy,
  3 khách (trường học có hạn mức nợ, văn phòng, sinh viên) và một đơn hẹn đang chờ duyệt mẫu.

Ngoài ra còn giữ các phần chung: tìm kiếm không dấu, lọc đơn theo trạng thái, loại, gấp, quá hẹn và
khoảng ngày, sao lưu tự động, đối soát tiền khi kết ca. Tiền in theo từng hình thức được cộng vào tiền
dự kiến của ca.

## 10. Phần giữ từ HOLO POS

Phần bán hàng tại quầy (đổi tên thành "Bán văn phòng phẩm"), khách hàng và công nợ, nhập hàng, kiểm kê,
xuất hủy, thẻ kho, ca, sao lưu, nhật ký, người dùng giữ nguyên đặc tả và kịch bản nghiệm thu T01–T24
trong `tests/acceptance.test.ts`. Đơn vị tính có thêm `Tờ` và `Ram`.
