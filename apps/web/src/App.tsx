// SPDX-License-Identifier: GPL-3.0-or-later
import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import type { MeDto } from '@printing/shared';
import { api, ApiError, setCsrf, setUnauthorizedHandler } from './lib/api.ts';
import { useApp } from './lib/store.ts';
import { GlobalDialogs } from './components/dialogs.tsx';
import { Layout } from './components/Layout.tsx';
import { Loading } from './components/ui.tsx';
import { Toasts } from './components/Toasts.tsx';
import { t } from './lib/i18n.ts';
import { LoginPage } from './pages/Login.tsx';
import { SetupPage } from './pages/Setup.tsx';
import { PosPage } from './pages/pos/PosPage.tsx';
import { OnboardingProvider } from './onboarding/index.ts';

const Dashboard = lazy(() => import('./pages/Dashboard.tsx'));
const Shifts = lazy(() => import('./pages/Shifts.tsx'));
const Sales = lazy(() => import('./pages/Sales.tsx'));
const Products = lazy(() => import('./pages/Products.tsx'));
const Labels = lazy(() => import('./pages/Labels.tsx'));
const Inventory = lazy(() => import('./pages/Inventory.tsx'));
const Receipts = lazy(() => import('./pages/Receipts.tsx'));
const Counts = lazy(() => import('./pages/Counts.tsx'));
const Adjustments = lazy(() => import('./pages/Adjustments.tsx'));
const Customers = lazy(() => import('./pages/Customers.tsx'));
const Suppliers = lazy(() => import('./pages/Suppliers.tsx'));
const Reports = lazy(() => import('./pages/Reports.tsx'));
const Users = lazy(() => import('./pages/Users.tsx'));
const Settings = lazy(() => import('./pages/Settings.tsx'));
const Backup = lazy(() => import('./pages/Backup.tsx'));
const About = lazy(() => import('./pages/About.tsx'));
const Guide = lazy(() => import('./onboarding/components.tsx'));
const PrintSale = lazy(() => import('./print/PrintSale.tsx'));
const PrintShift = lazy(() => import('./print/PrintShift.tsx'));
const PrintDebt = lazy(() => import('./print/PrintDebt.tsx'));
const PrintJob = lazy(() => import('./print/PrintJob.tsx'));
const QuickPrint = lazy(() => import('./pages/print/QuickPrint.tsx'));
const PrintOrders = lazy(() => import('./pages/print/PrintOrders.tsx'));
const PrintOrderDetail = lazy(() => import('./pages/print/PrintOrderDetail.tsx'));
const PrintPricing = lazy(() => import('./pages/print/PrintPricing.tsx'));
const Counters = lazy(() => import('./pages/print/Counters.tsx'));
const PrintReport = lazy(() => import('./pages/print/PrintReport.tsx'));

type Boot = 'loading' | 'setup' | 'login' | 'ready' | 'offline';

export function App() {
  const [boot, setBoot] = useState<Boot>('loading');
  const setMe = useApp((s) => s.setMe);
  const setMode = useApp((s) => s.setMode);
  const me = useApp((s) => s.me);
  const nav = useNavigate();
  const loc = useLocation();

  const load = async () => {
    try {
      const st = await api.get<{ setup: boolean; mode?: 'desktop' | 'server' }>('/setup/status');
      setMode(st.mode ?? 'desktop');
      if (!st.setup) return setBoot('setup');
      try {
        const m = await api.get<MeDto>('/auth/me');
        setCsrf(m.csrfToken);
        setMe(m);
        setBoot('ready');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) setBoot('login');
        else throw e;
      }
    } catch {
      setBoot('offline');
    }
  };

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setMe(null);
      setBoot('login');
    });
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (boot === 'loading') return <Loading />;
  if (boot === 'offline')
    return (
      <div className="flex h-full items-center justify-center p-8 text-center">
        <div>
          <div className="text-lg font-semibold">{t('Không kết nối được máy chủ HOLO Printing')}</div>
          <div className="mt-2 text-slate-500">{t('Hãy mở lại ứng dụng từ biểu tượng trên màn hình.')}</div>
          <button className="mt-4 rounded bg-brand-600 px-4 py-2 text-white" onClick={() => void load()}>
            {t('Thử lại')}
          </button>
        </div>
      </div>
    );
  if (boot === 'setup') return <SetupPage onDone={() => setBoot('login')} />;
  if (boot === 'login' || !me)
    return (
      <>
        <LoginPage
          onLogin={async () => {
            await load();
            // Điện thoại (màn hẹp): ở lại Tổng quan; máy tính: vào thẳng quầy in nhanh.
            // Thợ in (không có quyền thu tiền) vào danh sách đơn in.
            const canQuick = useApp.getState().can('print.create');
            if (loc.pathname === '/' || loc.pathname === '/login') nav(window.matchMedia('(min-width: 1024px)').matches ? (canQuick ? '/quick' : '/print-orders') : '/');
            else if (loc.pathname === '/quick' && !canQuick) nav('/print-orders');
          }}
        />
        <Toasts />
      </>
    );

  const isPrint = loc.pathname.startsWith('/print/');
  const routes = (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/print/sale/:id" element={<PrintSale />} />
        <Route path="/print/shift/:id" element={<PrintShift />} />
        <Route path="/print/debt/:id" element={<PrintDebt />} />
        <Route path="/print/job/:id" element={<PrintJob />} />
        <Route path="/quick" element={<QuickPrint />} />
        <Route path="/print-orders" element={<PrintOrders />} />
        <Route path="/print-orders/:id" element={<PrintOrderDetail />} />
        <Route path="/print-pricing" element={<PrintPricing />} />
        <Route path="/counters" element={<Counters />} />
        <Route path="/print-report" element={<PrintReport />} />
        <Route path="/" element={<Dashboard />} />
        <Route path="/pos" element={<PosPage />} />
        <Route path="/shifts" element={<Shifts />} />
        <Route path="/sales" element={<Sales />} />
        <Route path="/products" element={<Products />} />
        <Route path="/labels" element={<Labels />} />
        <Route path="/inventory" element={<Inventory />} />
        <Route path="/receipts" element={<Receipts />} />
        <Route path="/counts" element={<Counts />} />
        <Route path="/adjustments" element={<Adjustments />} />
        <Route path="/customers" element={<Customers />} />
        <Route path="/suppliers" element={<Suppliers />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/users" element={<Users />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/backup" element={<Backup />} />
        <Route path="/about" element={<About />} />
        <Route path="/guide" element={<Guide />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
  // Hướng dẫn / product tour (module độc lập, xem docs/onboarding.md)
  if (isPrint) return <OnboardingProvider>{routes}</OnboardingProvider>;
  return (
    <OnboardingProvider>
      <Layout>{routes}</Layout>
      <GlobalDialogs />
      <Toasts />
    </OnboardingProvider>
  );
}
