import React, { useState, useEffect } from 'react';
import { PosPage } from './pages/PosPage';
import { PublicReceiptPage } from './pages/PublicReceiptPage';
import { OwnerVoidApprovePage } from './pages/OwnerVoidApprovePage';
import { OwnerDashboardPage } from './pages/OwnerDashboardPage';
import { OrderHistoryPage } from './pages/OrderHistoryPage';
import { ReceivablesPage } from './pages/ReceivablesPage';
import { SuccessReceiptModal } from './components/pos/SuccessReceiptModal';

export interface AppProps {
  initialPath?: string;
}

export const App: React.FC<AppProps> = ({ initialPath }) => {
  const [currentPath, setCurrentPath] = useState<string>(() => {
    if (initialPath) return initialPath;
    return typeof window !== 'undefined' ? window.location.pathname : '/';
  });

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // 1. Digital Receipt Public Page: /r/:invoice
  if (currentPath.startsWith('/r/')) {
    const invoice = currentPath.slice(3).trim();
    return <PublicReceiptPage invoice={invoice} />;
  }

  // 2. Owner One-Click Void Approval Page: /void-approve
  if (currentPath.startsWith('/void-approve')) {
    return <OwnerVoidApprovePage />;
  }

  // 3. Owner Back-Office Dashboard: /owner or /admin
  if (currentPath.startsWith('/owner') || currentPath.startsWith('/admin')) {
    return <OwnerDashboardPage />;
  }

  // 4. Kitchen / Bar Active Queue & Main Audit Log: /history or /orders
  if (currentPath.startsWith('/history') || currentPath.startsWith('/orders')) {
    return (
      <>
        <OrderHistoryPage />
        <SuccessReceiptModal />
      </>
    );
  }

  // 5. Receivables / Piutang Page: /piutang or /receivables
  if (currentPath.startsWith('/piutang') || currentPath.startsWith('/receivables')) {
    return (
      <>
        <ReceivablesPage />
        <SuccessReceiptModal />
      </>
    );
  }

  // 5. Default Cashier Screen: PosPage
  return (
    <>
      <PosPage />
      <SuccessReceiptModal />
    </>
  );
};

export default App;
