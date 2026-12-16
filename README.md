# HOLO Printing

Phần mềm quản lý **tiệm in, photocopy**: tính giá in theo khổ giấy, số trang, màu, một hoặc hai mặt, loại giấy, có bậc giá theo số lượng; gia công (đóng gáy, cán màng, cắt, bế); in lấy ngay tại quầy và đơn hẹn có duyệt mẫu; trừ giấy theo số tờ in, kể cả tờ hỏng; số đếm máy theo ca; công nợ trường học và cơ quan. Có thể dùng theo một trong hai cách:

- **Cài trên một máy Windows** tại quầy: không cần Internet, dữ liệu nằm trên máy của bạn.
- **Cài lên máy chủ (VPS)**: chủ và nhân viên vào bằng trình duyệt từ bất cứ đâu, kể cả điện thoại.

Phần mềm tự do, giấy phép **GPL-3.0-or-later**, dùng miễn phí.

## Tính năng chính (bản 0.1)

- **In nhanh tại quầy (F1):** nhập khổ, màu, số mặt, số trang và số bản, giá tính ngay theo bậc; cộng gia công; thu tiền mặt, chuyển khoản, thẻ hoặc ghi nợ; giấy bị trừ ngay.
- **Đơn hẹn:** nhận file, duyệt mẫu, chờ in, đang in, gia công, xong, đã giao; cọc, giao từng phần, phụ thu gấp, hẹn trả, lọc đơn quá hẹn.
- **Sản xuất:** ghi số bản, tờ đạt, tờ hỏng và máy in cho từng lần in; in lại phải có lý do; tính chi phí giấy và mực cho từng đơn.
- **Bảng giá:** các quy tắc giá có bậc theo tổng số trang, gia công theo cuốn, theo tờ hoặc theo đơn, máy in kèm chi phí mực.
- **Số đếm máy:** ghi số đầu ca và cuối ca, đối chiếu với số mặt in đã ghi, cảnh báo khi lệch.
- **File khách:** sau khi giao có hạn xóa file; Tổng quan nhắc các đơn đã quá hạn.
- **Kiểm soát:** vai trò Chủ, Quản lý, Thu ngân, Thợ in; sửa, hủy và giảm giá phải có lý do, vượt quyền thì cần PIN quản lý; chống gửi trùng; nhật ký thao tác.
- **Giữ từ HOLO POS:** bán văn phòng phẩm tại quầy, kho giấy và vật tư (nhập, kiểm kê, xuất hủy), khách hàng và công nợ, ca làm việc và đối soát tiền, báo cáo và xuất Excel, sao lưu tự động.

Xem thêm: [mô tả sản phẩm](docs/01-mo-ta-san-pham.md), [đặc tả](docs/02-dac-ta.md), [kế hoạch](docs/03-ke-hoach.md).

## Cài đặt (người dùng)

Tải tại [trang Releases](https://github.com/sondv18/holo_printing/releases): `PrintingHoloAI-<phiên bản>-Setup.exe` (cài cho người dùng hiện tại, không cần quyền Administrator) hoặc bản `portable.zip` (giải nén và chạy `PrintingHoloAI.exe`). Yêu cầu Windows 10/11 64-bit có Microsoft Edge. Xem [hướng dẫn nhanh](docs/user-guide/HUONG-DAN-NHANH.txt).

## Cài lên máy chủ (VPS)

Một lệnh trên VPS Ubuntu/Debian (Docker + HTTPS tự động):

```bash
curl -fsSL https://raw.githubusercontent.com/sondv18/holo_printing/main/deploy/install.sh -o install.sh
sudo bash install.sh
```

Chi tiết: [Cài HOLO Printing lên máy chủ](docs/user-guide/cai-dat-may-chu-vps.md). Image: `ghcr.io/sondv18/holo_printing`.

## Phát triển

Mã nguồn: https://github.com/sondv18/holo_printing


Yêu cầu: Node.js ≥ 26 (dùng `node:sqlite`), pnpm 10, Windows để build launcher.

```powershell
pnpm install
pnpm test            # kiểm thử (vitest) - gồm nghiệm thu T01–T24 và test tiệm in đặt tên theo mã BR
pnpm typecheck
pnpm build           # build web (Vite) + bundle server (esbuild)
pnpm package         # đóng gói release/ (launcher C#, runtime Node, portable zip, Setup.exe nếu có NSIS)
```

Chạy thử khi phát triển: `pnpm --filter @printing/server dev` (cổng 48230, dữ liệu theo `PR_DATA_DIR`) và `pnpm --filter @printing/web dev` (Vite proxy `/api`).

Cấu trúc:

| Thư mục | Nội dung |
|---|---|
| `apps/server` | Fastify + node:sqlite, nghiệp vụ trong `src/application`, HTTP trong `src/http` |
| `apps/web` | React + Vite + Tailwind, màn tiệm in tại `src/pages/print` |
| `packages/shared` | Tính giá in (`printing.ts`), tiền tệ số nguyên, VietQR, phân quyền, schema zod, i18n |
| `launcher` | Launcher C# .NET Framework 4.8 (khay hệ thống, chạy server ẩn, mở Edge `--app`) |
| `installer` | Script NSIS |
| `docs` | Mô tả, đặc tả (BR), kế hoạch, kiến trúc, ADR, hướng dẫn |

## Giấy phép

Copyright © HOLO Printing contributors. Phát hành theo [GNU GPL v3 hoặc mới hơn](LICENSE). Phần mềm cung cấp "nguyên trạng", không bảo hành. Các thành phần bên thứ ba giữ giấy phép riêng (xem `THIRD_PARTY_LICENSES.txt` trong bản phát hành).

## Miễn trừ trách nhiệm, điều khoản bổ sung, bảo mật

HOLO Printing được cung cấp **nguyên trạng, không có bảo hành**. Tác giả chỉ chịu trách nhiệm về bản phát hành chính thức tại kho mã này; **bản do người khác sửa đổi, đóng gói lại hoặc tải từ nguồn khác thuộc trách nhiệm của người sửa đổi, phân phối**, kể cả lỗi bảo mật do họ gây ra.

- [MIEN-TRU-TRACH-NHIEM.md](MIEN-TRU-TRACH-NHIEM.md): miễn trừ trách nhiệm (tiếng Việt, có tóm tắt tiếng Anh).
- [DIEU-KHOAN-BO-SUNG.md](DIEU-KHOAN-BO-SUNG.md): điều khoản bổ sung theo Điều 7 GPL-3 (bản sửa đổi phải ghi rõ, không dùng tên và thương hiệu HOLO, bồi hoàn).
- [SECURITY.md](SECURITY.md): cơ chế bảo mật và cách báo lỗ hổng (báo riêng, không mở issue công khai).

The additional terms under GPLv3 section 7 in `DIEU-KHOAN-BO-SUNG.md` apply to this program and all modified versions.
