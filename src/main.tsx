import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import AppErrorBoundary from './components/AppErrorBoundary.tsx';
import {ToastProvider} from './components/ToastProvider.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary scope="app">
    <ToastProvider>
      <App />
    </ToastProvider>
  </AppErrorBoundary>
);
