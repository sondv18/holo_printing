# HOLO Printing — ghi chú cho Claude

- Phần mềm quản lý tiệm in, photocopy. **Bản 0.1 = Giai đoạn 1** (`docs/release-notes/v0.1.0.md`). Mô tả, đặc tả
  (mã quy tắc BR) và kế hoạch nằm ở `docs/01-…`, `docs/02-dac-ta.md`, `docs/03-ke-hoach.md`.
- Dựng từ HOLO POS (`D:/ai_code/pos_local`, chỉ đọc). Khuôn gốc: `D:/ai_code/content_holoai/docs/KHUON-DU-AN.md`.
- Monorepo pnpm:
  - `apps/server`: Fastify 5 + node:sqlite;
  - `apps/web`: React 19 + Vite + Tailwind 4;
  - `packages/shared` (`@printing/shared`): zod, phân quyền, i18n, và `printing.ts` chứa các hàm tính giá dùng chung;
  - `launcher` (C#, .NET 4.8) và `installer` (NSIS).
- Phần tiệm in:
  - máy chủ: `apps/server/src/application/printing.ts`, migration `0002_printing`, các route `/api/v1/print/...`;
  - web: `apps/web/src/pages/print/*`;
  - test: `tests/printing.test.ts`, đặt tên theo mã BR.
- Tên kỹ thuật `PrintingHoloAI`, tiền tố biến môi trường `PR_`, cổng 48230, cookie `prsid`, localStorage `pr.`, repo `sondv18/holo_printing`.
- Node 26 portable trên máy dev: `export PATH="/d/ai_code/pos_local/.tools/node:$PATH"`. Không dùng được npx, hãy dùng `pnpm exec`.
- Trước khi commit chạy `pnpm typecheck && pnpm lint && TZ=UTC pnpm test && pnpm build`. Test không được phụ thuộc múi giờ máy.
- Các quy tắc không được phá:
  - tiền là số nguyên đồng; số lượng tồn là milli (1 tờ = 1000); thời gian là mili-giây UTC;
  - tồn kho chỉ đổi qua `postMovement` trong `tx()`, kèm audit;
  - giấy in trừ bằng `print_use` / `print_waste`;
  - migration chỉ thêm mới;
  - lỗi API có dạng `{code,message,details}`;
  - 428 APPROVAL_REQUIRED thì hỏi PIN rồi gửi lại kèm `X-Approval-Token`;
  - các thao tác tạo, thu tiền và ghi nợ đều nhận `Idempotency-Key`.
- i18n: khóa là câu tiếng Việt `t('…')`; bản tiếng Anh ở `packages/shared/src/i18n/en/*.ts` (phần tiệm in ở `en/printing.ts`).
  Test bắt buộc mọi khóa đều có bản dịch.
- Giữ giấy phép và miễn trừ theo mục 9 của khuôn (MIEN-TRU-TRACH-NHIEM, DIEU-KHOAN-BO-SUNG, SECURITY, ô đồng ý ở màn
  Thiết lập lần đầu). Không nhúng khóa hay mật khẩu mặc định vào mã. Không đưa dữ liệu khách thật vào test.
  Dữ liệu thử để ở `.devdata/` (đã gitignore).
