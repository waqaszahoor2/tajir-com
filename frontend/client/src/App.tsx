// App — HashRouter with routes for all 11 pages, matching the HTML's
// `pages` map (route keys: dashboard, pos, sales, inventory, products,
// purchases, analytics, contacts, assistant, settings, welcome).
//
// The HTML used hash routes (#dashboard, #pos, ...). React Router's
// HashRouter produces #/dashboard-style URLs; the route KEYS are preserved.
// /login is NOT a separate route in this HTML — auth is a modal over the
// welcome page (see components/AuthModal.tsx, rendered here at App level so
// it can overlay any page).
//
// Page components are imported from src/pages/ and are created by the page
// workers. The build/typecheck will fail on the missing page modules until
// they exist — that is expected; see README.md.

import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './hooks/useAuth';
import { ShopProvider } from './hooks/useShop';
import { ToastProvider } from './hooks/useToast';
import { MainLayout } from './layouts/MainLayout';
import { AuthModal } from './components/AuthModal';
import { Toast } from './components/Toast';
import { WelcomePage } from './pages/WelcomePage';
import { DashboardPage } from './pages/DashboardPage';
import { PosPage } from './pages/PosPage';
import { SalesPage } from './pages/SalesPage';
import { InventoryPage } from './pages/InventoryPage';
import { ProductsPage } from './pages/ProductsPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { ContactsPage } from './pages/ContactsPage';
import { AssistantPage } from './pages/AssistantPage';
import { SettingsPage } from './pages/SettingsPage';

function withLayout(element: React.ReactNode) {
  return <MainLayout>{element}</MainLayout>;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <ShopProvider>
          <HashRouter>
            <Routes>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/welcome" element={<WelcomePage />} />
              <Route path="/dashboard" element={withLayout(<DashboardPage />)} />
              <Route path="/pos" element={withLayout(<PosPage />)} />
              <Route path="/sales" element={withLayout(<SalesPage />)} />
              <Route path="/inventory" element={withLayout(<InventoryPage />)} />
              <Route path="/products" element={withLayout(<ProductsPage />)} />
              <Route path="/purchases" element={withLayout(<PurchasesPage />)} />
              <Route path="/analytics" element={withLayout(<AnalyticsPage />)} />
              <Route path="/contacts" element={withLayout(<ContactsPage />)} />
              <Route path="/assistant" element={withLayout(<AssistantPage />)} />
              <Route path="/settings" element={withLayout(<SettingsPage />)} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
            <AuthModal />
            <Toast />
          </HashRouter>
        </ShopProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
