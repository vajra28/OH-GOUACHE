import { useEffect, useState } from 'react';

export type LayoutMode = 'phone-portrait' | 'phone-landscape' | 'tablet-desktop';

export interface ViewportLayout {
  mode: LayoutMode;
  width: number;
  height: number;
  isLandscape: boolean;
}

function readViewportLayout(): ViewportLayout {
  if (typeof window === 'undefined') {
    return { mode: 'tablet-desktop', width: 1280, height: 800, isLandscape: true };
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  const isLandscape = width > height;

  let mode: LayoutMode;
  if (width >= 768 && height >= 540) {
    mode = 'tablet-desktop';
  } else if (isLandscape && height < 540) {
    mode = 'phone-landscape';
  } else {
    mode = 'phone-portrait';
  }

  return { mode, width, height, isLandscape };
}

export function useViewportLayout(): ViewportLayout {
  const [layout, setLayout] = useState<ViewportLayout>(readViewportLayout);

  useEffect(() => {
    let timerId: number | null = null;

    const update = () => {
      const next = readViewportLayout();
      setLayout((prev) =>
        prev.mode === next.mode &&
        prev.width === next.width &&
        prev.height === next.height &&
        prev.isLandscape === next.isLandscape
          ? prev
          : next
      );
    };

    const handleOrientation = () => {
      update();
      if (timerId !== null) window.clearTimeout(timerId);
      // Android WebView / Chrome updates safe-area insets & innerWidth slightly after rotation
      timerId = window.setTimeout(update, 140);
    };

    const orientObj = typeof screen !== 'undefined' ? screen.orientation : undefined;
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', handleOrientation);
    window.visualViewport?.addEventListener('resize', update);
    orientObj?.addEventListener?.('change', handleOrientation);

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', handleOrientation);
      window.visualViewport?.removeEventListener('resize', update);
      orientObj?.removeEventListener?.('change', handleOrientation);
    };
  }, []);

  return layout;
}
