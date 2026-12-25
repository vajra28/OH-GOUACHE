import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const isAndroidNative =
  typeof window !== 'undefined' && 'AndroidExportBridge' in window;

const isIosTouch =
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent || '') ||
    (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1));

if (typeof document !== 'undefined') {
  if (isAndroidNative) {
    document.documentElement.classList.add('is-android-native');
  }
  if (isIosTouch) {
    document.documentElement.classList.add('is-ios-touch');
  }
}

if (typeof window !== 'undefined' && !isAndroidNative && 'serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        for (const r of regs) r.unregister();
      })
      .catch(() => {});
  } else if (
    window.location.protocol === 'https:' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
  ) {
    let reloadedForSw = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloadedForSw) return;
      reloadedForSw = true;
      window.location.reload();
    });
    import('virtual:pwa-register')
      .then(({registerSW}) => {
        const updateSW = registerSW({
          immediate: true,
          onNeedRefresh() {
            updateSW(true);
          },
        });
      })
      .catch(() => {});
  }
}

createRoot(document.getElementById('root')!).render(<App />);
