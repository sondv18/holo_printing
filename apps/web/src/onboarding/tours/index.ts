// SPDX-License-Identifier: GPL-3.0-or-later
// Nội dung các tour của HOLO Printing. Chỉ là dữ liệu: câu tiếng Việt gốc (dịch ở ../i18n.ts) + tên data-tour.
// Thêm tour mới: viết một TourDef, thêm vào TOURS, gắn data-tour="..." vào JSX của màn tương ứng,
// thêm bản dịch tiếng Anh vào ../i18n.en.ts. onboarding.test.ts tự kiểm tra selector có trong mã nguồn.
import type { ChecklistItemDef, JourneyDef, TourDef } from '../types.ts';

const welcome: TourDef = {
  id: 'welcome',
  title: 'Chào mừng đến HOLO Printing',
  screen: 'Tổng quan',
  summary: 'Làm quen menu, quầy in nhanh và danh sách việc cần làm.',
  routes: ['/'],
  steps: [
    {
      title: 'Chào mừng đến HOLO Printing',
      body: 'Hướng dẫn sẽ đi lần lượt qua các màn chính của tiệm in. Bấm "Tiếp" để xem, "Bỏ qua" để dừng; mở lại và tiếp tục bất cứ lúc nào ở mục Hướng dẫn.',
    },
    {
      target: ['nav-main', 'nav-mobile-menu'],
      title: 'Menu chính',
      body: 'Các màn được chia theo nhóm: In ấn, Bán hàng, Hàng hóa & kho, Quản trị. Bạn chỉ thấy các màn mà tài khoản được phép dùng.',
      side: 'right',
    },
    {
      target: 'nav-quick',
      device: 'desktop',
      optional: true,
      title: 'Quầy in nhanh (F1)',
      body: 'Bấm đây hoặc phím F1 ở bất kỳ đâu để mở quầy in, photocopy lấy ngay.',
      side: 'bottom',
    },
    {
      target: 'onb-checklist',
      route: '/',
      optional: true,
      title: 'Việc cần làm để bắt đầu',
      body: 'Danh sách 6 việc tự đánh dấu khi bạn làm xong (tính từ dữ liệu của tiệm). Bấm một việc để được hướng dẫn từng bước.',
      side: 'bottom',
    },
    {
      target: 'onb-help',
      title: 'Cần trợ giúp?',
      body: 'Nút ❓ ở góc màn hình mở hướng dẫn từ màn đang xem đến hết, hoặc chỉ màn đó. Trang Hướng dẫn trong menu cho xem lại toàn bộ hoặc tiếp tục từ chỗ dừng.',
      side: 'left',
    },
  ],
};

const storeInfo: TourDef = {
  id: 'store-info',
  title: 'Thông tin tiệm',
  screen: 'Cài đặt tiệm',
  summary: 'Tên, số điện thoại, địa chỉ in trên hóa đơn và phiếu hẹn.',
  routes: ['/settings'],
  perms: ['settings.manage'],
  steps: [
    {
      target: 'settings-store',
      route: '/settings',
      title: 'Thông tin tiệm',
      body: 'Điền số điện thoại, địa chỉ, mã số thuế và lời chào cuối hóa đơn. Các thông tin này in trên hóa đơn và phiếu hẹn.',
      side: 'bottom',
    },
    {
      target: 'settings-print',
      title: 'Khổ giấy hóa đơn',
      body: 'Chọn khổ 80 mm hoặc 58 mm. Bật "In im lặng" để in thẳng ra máy in mặc định, không hiện hộp thoại.',
      side: 'top',
    },
    {
      target: 'settings-save',
      title: 'Lưu cài đặt',
      body: 'Bấm "Lưu cài đặt" sau khi sửa. Việc này trong danh sách tự đánh dấu xong khi đã có số điện thoại hoặc địa chỉ.',
      side: 'bottom',
    },
  ],
};

const pricing: TourDef = {
  id: 'pricing',
  title: 'Bảng giá in',
  screen: 'Bảng giá in',
  summary: 'Giá theo khổ, màu, số mặt, loại giấy và bậc số trang; gia công; máy in.',
  routes: ['/print-pricing'],
  perms: ['print.pricing'],
  steps: [
    {
      target: 'pricing-tabs',
      route: '/print-pricing',
      title: 'Bảng giá, gia công, máy in',
      body: 'Thẻ Bảng giá in: giá từng trang. Gia công: đóng gáy, ép plastic, cắt, bế (tính theo cuốn, tờ hoặc đơn). Máy in: chi phí mực mỗi mặt. Cài đặt in: phụ thu đơn gấp.',
      side: 'bottom',
    },
    {
      target: 'pricing-add',
      title: 'Thêm bảng giá',
      body: 'Mỗi bảng giá là một tổ hợp khổ giấy, màu, số mặt và loại giấy, gắn với mặt hàng giấy trong kho để trừ tồn. Thêm các bậc: in càng nhiều trang càng rẻ.',
      side: 'bottom',
    },
  ],
};

const products: TourDef = {
  id: 'products',
  title: 'Giấy và văn phòng phẩm',
  screen: 'Sản phẩm',
  summary: 'Thêm giấy in, vật tư và văn phòng phẩm bán kèm.',
  routes: ['/products'],
  perms: ['products.write'],
  steps: [
    {
      target: 'products-tabs',
      route: '/products',
      title: 'Sản phẩm, danh mục, đơn vị',
      body: 'Giấy in (A4 70gsm, Couché...), vật tư và văn phòng phẩm đều là sản phẩm. Đơn vị tính: Tờ, Ram, Hộp...',
      side: 'bottom',
    },
    {
      target: 'products-filter',
      title: 'Tìm và lọc',
      body: 'Gõ tên (không dấu), mã hàng hoặc quét mã vạch; lọc theo danh mục, đang bán hoặc ngừng bán.',
      side: 'bottom',
    },
    {
      target: 'products-add',
      title: 'Thêm sản phẩm',
      body: 'Bấm "Thêm sản phẩm" để mở form. Hướng dẫn sẽ tự đi tiếp khi form hiện ra.',
      side: 'bottom',
      advanceWhen: { appear: 'product-form' },
    },
    {
      target: 'product-form',
      optional: true,
      title: 'Thông tin sản phẩm',
      body: 'Với giấy in: đơn vị cơ bản là Tờ, thêm đơn vị quy đổi Ram = 500 Tờ để nhập kho cho nhanh. Bấm Lưu khi xong.',
      side: 'top',
    },
  ],
};

const inventory: TourDef = {
  id: 'inventory',
  title: 'Nhập giấy và tồn kho',
  screen: 'Nhập giấy & kho',
  summary: 'Tạo phiếu nhập giấy, vật tư; xem tồn và giấy sắp hết.',
  routes: ['/receipts', '/inventory'],
  perms: ['inventory.receive'],
  steps: [
    {
      target: 'receipts-new',
      route: '/receipts',
      title: 'Tạo phiếu nhập',
      body: 'Mỗi lần nhập giấy, mực, vật tư tạo một phiếu: chọn hàng, số lượng, giá nhập rồi "Xác nhận nhập kho". Giá vốn tự tính bình quân và dùng để tính chi phí giấy của đơn in.',
      side: 'bottom',
    },
    {
      target: 'receipts-list',
      title: 'Danh sách phiếu nhập',
      body: 'Phiếu nháp có thể sửa tiếp; phiếu đã nhập kho không sửa được, chỉ hủy (tồn kho được trả lại).',
      side: 'top',
    },
    {
      target: 'inventory-stats',
      route: '/inventory',
      title: 'Tồn kho',
      body: 'Giấy được trừ tự động theo số tờ in (kể cả tờ hỏng). Ở đây xem số mặt hàng và giá trị tồn.',
      side: 'bottom',
    },
    {
      target: 'inventory-filter',
      title: 'Giấy sắp hết',
      body: 'Đánh dấu "Chỉ hàng hết / âm" để biết cần nhập gì. Bấm vào một dòng để xem thẻ kho (lịch sử nhập, xuất).',
      side: 'bottom',
    },
  ],
};

const customers: TourDef = {
  id: 'customers',
  title: 'Khách hàng và công nợ',
  screen: 'Khách hàng',
  summary: 'Khách quen, trường học, cơ quan; hạn mức và thu nợ.',
  routes: ['/customers'],
  perms: ['customers.write'],
  steps: [
    {
      target: 'customers-add',
      route: '/customers',
      title: 'Thêm khách quen',
      body: 'Trường học, công ty, cơ quan hay in nhiều: thêm khách để ghi nợ, đặt hạn mức nợ và tìm lại đơn cũ nhanh.',
      side: 'bottom',
    },
    {
      target: 'customers-filter',
      title: 'Tìm khách, xem công nợ',
      body: 'Gõ tên, số điện thoại hoặc mã khách; "Chỉ khách đang nợ" để biết cần thu. Bấm vào khách để xem lịch sử và thu nợ.',
      side: 'bottom',
    },
  ],
};

const quick: TourDef = {
  id: 'quick',
  title: 'Quầy in nhanh',
  screen: 'Quầy in nhanh',
  summary: 'In, photocopy lấy ngay: tính giá theo bậc, trừ giấy, thu tiền.',
  routes: ['/quick'],
  perms: ['print.create'],
  steps: [
    {
      target: 'quick-items',
      route: '/quick',
      title: 'Dòng in',
      body: 'Chọn bảng giá (khổ, màu, mặt, giấy), gõ số trang và số bản. Giá tự áp theo bậc. Ghi thêm tờ hỏng để trừ đủ giấy.',
      side: 'bottom',
    },
    {
      target: 'quick-finishings',
      title: 'Gia công',
      body: 'Thêm đóng gáy, ép plastic, cắt xén... Tiền gia công cộng vào tổng.',
      side: 'top',
    },
    {
      target: 'quick-customer',
      title: 'Khách hàng (không bắt buộc)',
      body: 'Chọn khách quen để ghi nợ; ghi tên file hoặc nguồn tài liệu để tìm lại khi khách in thêm.',
      side: 'left',
    },
    {
      target: 'quick-pay',
      title: 'Thu tiền',
      body: 'Tiền mặt (tự tính tiền thối), chuyển khoản, thẻ hoặc ghi nợ. Bấm Thu: tiền vào ca, giấy trừ khỏi kho, hóa đơn được in.',
      side: 'left',
    },
  ],
};

const orders: TourDef = {
  id: 'orders',
  title: 'Đơn hẹn và sản xuất',
  screen: 'Đơn in',
  summary: 'Nhận đơn hẹn, duyệt mẫu, ghi in, gia công, giao hàng và thu tiền.',
  routes: ['/print-orders'],
  steps: [
    {
      target: 'orders-new',
      route: '/print-orders',
      optional: true,
      title: 'Nhận đơn in',
      body: 'Đơn in số lượng lớn, hẹn ngày trả: nhập khách, hạn trả, file, dòng in, gia công. Có thể yêu cầu khách duyệt mẫu, đánh dấu đơn gấp và thu cọc.',
      side: 'bottom',
    },
    {
      target: 'orders-filter',
      route: '/print-orders',
      title: 'Lọc đơn',
      body: 'Mặc định hiện các đơn đang xử lý, đơn gấp lên đầu. Lọc theo trạng thái, đơn gấp, quá hẹn; tìm theo số đơn, khách, file.',
      side: 'bottom',
    },
    {
      target: 'orders-list',
      title: 'Mở một đơn',
      body: 'Mỗi đơn đi qua các bước: nhận file → duyệt mẫu → chờ in → đang in → gia công → xong → đã giao. Bấm vào một đơn để xem; hướng dẫn sẽ tự đi tiếp khi đơn mở ra.',
      side: 'top',
      advanceWhen: { appear: 'order-items' },
    },
    {
      target: 'order-actions',
      optional: true,
      title: 'Chuyển bước',
      body: 'Bấm nút → để chuyển đơn sang bước kế (chờ in, đang in, gia công, xong). Giao hàng được giao từng phần. Sửa hẹn, đổi người phụ trách hoặc hủy đơn (phải ghi lý do).',
      side: 'bottom',
    },
    {
      target: 'order-items',
      optional: true,
      title: 'Ghi sản lượng in',
      body: 'Thợ in bấm "Ghi in" sau mỗi lần in: máy, số bản, tờ đạt, tờ hỏng. Giấy trừ theo tờ thật, in lại phải có lý do.',
      side: 'top',
    },
    {
      target: 'order-money',
      optional: true,
      title: 'Tiền của đơn',
      body: 'Tổng tiền, đã thu, còn phải trả. Thu cọc, thu tiền khi giao hoặc ghi nợ cho khách quen.',
      side: 'left',
    },
  ],
};

const counters: TourDef = {
  id: 'counters',
  title: 'Số đếm máy theo ca',
  screen: 'Số đếm máy',
  summary: 'Ghi số đếm đầu ca, cuối ca; đối chiếu với số mặt in đã ghi.',
  routes: ['/counters'],
  perms: ['print.counter'],
  steps: [
    {
      target: 'counters-filter',
      route: '/counters',
      title: 'Chọn ca',
      body: 'Mặc định là ca đang mở. Chọn khoảng ngày để xem lại số đếm các ca cũ.',
      side: 'bottom',
    },
    {
      target: 'counters-table',
      title: 'Nhập số đếm, xem chênh lệch',
      body: 'Đầu ca và cuối ca nhập số đếm trên máy rồi bấm Lưu. Cột Chênh lệch báo đỏ khi máy đếm nhiều hơn số mặt in đã ghi trên đơn: có lượt in chưa vào đơn.',
      side: 'top',
    },
  ],
};

const printReport: TourDef = {
  id: 'print-report',
  title: 'Báo cáo in',
  screen: 'Báo cáo in',
  summary: 'Doanh thu in, chi phí giấy, mực, gia công, lãi gộp; sản lượng máy.',
  routes: ['/print-report'],
  perms: ['reports.view'],
  steps: [
    {
      target: 'print-report-filter',
      route: '/print-report',
      title: 'Khoảng ngày',
      body: 'Chọn hôm nay, hôm qua, 7 ngày, tháng này hoặc khoảng tùy ý.',
      side: 'bottom',
    },
    {
      target: 'print-report-stats',
      optional: true,
      title: 'Doanh thu và lãi gộp',
      body: 'Doanh thu in, chi phí giấy, mực, gia công và lãi gộp trong khoảng đã chọn. Bên dưới: sản lượng từng máy, giấy đã dùng, lãi từng đơn.',
      side: 'bottom',
    },
    {
      target: 'print-report-export',
      title: 'Xuất Excel',
      body: 'Tải báo cáo về máy để gửi kế toán hoặc lưu trữ.',
      side: 'left',
    },
  ],
};

const stationeryPos: TourDef = {
  id: 'pos',
  title: 'Bán văn phòng phẩm',
  screen: 'Bán văn phòng phẩm',
  summary: 'Bán giấy, bìa, bút, file... theo mã vạch: tìm hàng, giỏ, khách, thanh toán, in lại.',
  routes: ['/pos'],
  perms: ['sales.create'],
  steps: [
    {
      target: 'pos-open-shift',
      route: '/pos',
      optional: true,
      title: 'Mở ca trước khi bán',
      body: 'Nhập tiền mặt đang có trong két rồi bấm "Mở ca". Hướng dẫn sẽ tự đi tiếp khi ca đã mở.',
      advanceWhen: { appear: 'pos-search' },
    },
    {
      target: 'pos-search',
      route: '/pos',
      title: 'Tìm hàng (F3)',
      body: 'Màn này bán hàng có sẵn: văn phòng phẩm, giấy ram, bìa, file. Tiền in, photo theo trang thì thu ở Quầy in nhanh. Quét mã vạch hoặc gõ tên rồi Enter.',
      side: 'bottom',
    },
    {
      target: 'pos-cart',
      title: 'Giỏ hàng',
      body: 'Sửa số lượng (+/-), bấm vào đơn giá để giảm giá hoặc sửa giá dòng. F2 tạo đơn mới khi cần phục vụ hai khách cùng lúc.',
      side: 'top',
    },
    {
      target: 'pos-customer',
      title: 'Chọn khách (F4)',
      body: 'Gắn khách quen (trường học, công ty) để bán giá sỉ hoặc ghi nợ. Không chọn = khách lẻ.',
      side: 'left',
    },
    {
      target: 'pos-pay',
      title: 'Thanh toán (F9)',
      body: 'Tiền mặt (tự tính tiền thừa), chuyển khoản, thẻ, kết hợp hoặc ghi nợ. Thanh toán xong hóa đơn được in.',
      side: 'top',
    },
    {
      target: 'pos-reprint',
      title: 'In lại đơn trước (F10)',
      body: 'Khách cần thêm một bản hóa đơn? Bấm đây hoặc F10.',
      side: 'top',
    },
  ],
};

const stationerySales: TourDef = {
  id: 'sales',
  title: 'Đơn đã bán',
  screen: 'Đơn đã bán',
  summary: 'Tra cứu đơn văn phòng phẩm đã bán, in lại, hủy đơn.',
  routes: ['/sales'],
  steps: [
    {
      target: 'sales-filter',
      route: '/sales',
      title: 'Tìm đơn',
      body: 'Chọn khoảng ngày, gõ số phiếu, tên hoặc số điện thoại khách; lọc đơn hoàn thành hoặc đã hủy. Đơn in, photo xem ở màn Đơn in.',
      side: 'bottom',
    },
    {
      target: 'sales-list',
      title: 'Danh sách đơn',
      body: 'Thời gian, khách, thu ngân, tiền ghi nợ và tổng tiền. Bấm một đơn để xem chi tiết; hướng dẫn tự đi tiếp khi chi tiết mở ra.',
      side: 'top',
      advanceWhen: { appear: 'sale-detail' },
    },
    {
      target: 'sale-detail',
      optional: true,
      title: 'In lại hoặc hủy đơn',
      body: 'Xem từng dòng hàng và cách thanh toán. "In lại" in thêm hóa đơn; "Hủy đơn" cần lý do, hàng được hoàn về kho.',
      side: 'bottom',
    },
  ],
};

const stationeryReports: TourDef = {
  id: 'reports',
  title: 'Báo cáo bán văn phòng phẩm',
  screen: 'Báo cáo',
  summary: 'Doanh thu, lãi gộp văn phòng phẩm, công nợ khách, đơn hủy; xuất Excel.',
  routes: ['/reports'],
  perms: ['reports.view'],
  steps: [
    {
      target: 'reports-tabs',
      route: '/reports',
      title: 'Các loại báo cáo',
      body: 'Doanh thu và lãi gộp hàng bán ở màn Bán văn phòng phẩm; công nợ khách hàng; đơn hủy. Doanh thu in, chi phí giấy mực, sản lượng máy xem ở Báo cáo in.',
      side: 'bottom',
    },
    {
      target: 'reports-filter',
      optional: true,
      title: 'Khoảng ngày và cách nhóm',
      body: 'Chọn hôm nay, tuần, tháng hoặc khoảng tùy ý; nhóm theo ngày, sản phẩm, danh mục, thu ngân, khách hàng hoặc hình thức thanh toán.',
      side: 'bottom',
    },
    {
      target: 'reports-stats',
      optional: true,
      title: 'Số liệu tổng',
      body: 'Doanh thu thuần, lãi gộp, bán ghi nợ và đơn hủy trong khoảng đã chọn.',
      side: 'bottom',
    },
    {
      target: 'reports-export',
      title: 'Xuất Excel / CSV',
      body: 'Tải báo cáo về máy để gửi kế toán hoặc lưu trữ.',
      side: 'left',
    },
  ],
};

export const TOURS: TourDef[] = [welcome, storeInfo, pricing, products, inventory, customers, quick, orders, counters, printReport, stationeryPos, stationerySales, stationeryReports];

/**
 * Hành trình đầy đủ theo thứ tự nghiệp vụ tiệm in: cài đặt → bảng giá → giấy, vật tư → khách → nhận đơn →
 * sản xuất, giao hàng, thu tiền → số đếm máy → báo cáo. Màn không có quyền thì tự bỏ qua
 * (thợ in: Tổng quan → Đơn in → Số đếm máy).
 */
export const FULL_JOURNEY: JourneyDef = {
  id: 'journey-full',
  title: 'Hướng dẫn đầy đủ',
  summary: 'Đi lần lượt qua các màn chính, từ cài đặt tiệm, bảng giá, giấy tới nhận đơn, in, giao và xem báo cáo.',
  tourIds: ['welcome', 'store-info', 'pricing', 'products', 'inventory', 'customers', 'quick', 'orders', 'counters', 'print-report'],
  autoStartRoles: ['admin'],
};
export const JOURNEYS: JourneyDef[] = [FULL_JOURNEY];

/** Checklist người mới (chỉ hiện cho chủ tiệm, xem CHECKLIST_PERM). */
export const CHECKLIST: ChecklistItemDef[] = [
  { id: 'store-info', title: 'Điền thông tin tiệm', tourId: 'store-info', fact: 'storeInfo' },
  { id: 'pricing', title: 'Lập bảng giá in', tourId: 'pricing', fact: 'hasRule' },
  { id: 'stock', title: 'Nhập giấy vào kho', tourId: 'inventory', fact: 'hasReceipt' },
  { id: 'first-order', title: 'Nhận đơn in đầu tiên', tourId: 'quick', fact: 'hasOrder' },
  { id: 'counters', title: 'Ghi số đếm máy', tourId: 'counters', events: ['visit:/counters'] },
  { id: 'reports', title: 'Xem báo cáo in', tourId: 'print-report', events: ['visit:/print-report'] },
];

/** Quyền cần có để thấy checklist người mới (chủ tiệm). */
export const CHECKLIST_PERM = 'settings.manage';
