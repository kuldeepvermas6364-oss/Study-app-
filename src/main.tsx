import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/common/ErrorBoundary.tsx';
import { AuthProvider } from './context/AuthContext.tsx';
import './index.css';

// Google Maps Platform Tier-1 global auth & console quota listener
if (typeof window !== 'undefined') {
  const win = window as Window & { gm_authFailure?: () => void };
  win.gm_authFailure = () => {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  };

  const originalConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    originalConsoleError(...args);
    try {
      const joined = args.map((a) => (typeof a === 'string' ? a : String(a ?? ''))).join(' ');
      if (/OverQuotaMapError|QuotaExceededError/i.test(joined)) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    } catch {
      // Ignore inspector serialization issues
    }
  };
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary
    title="VidyaSetu encountered an unexpected error"
    description="Please tap Try Again or Reload App to return to your study dashboard."
  >
    <AuthProvider>
      <App />
    </AuthProvider>
  </ErrorBoundary>
);
