import localFont from 'next/font/local';

export const vazirmatn = localFont({
  src: './Vazirmatn-Variable.woff2',
  variable: '--font-vazirmatn',
  weight: '100 900',
  display: 'swap',
  preload: true,
  fallback: ['Tahoma', 'Segoe UI', 'system-ui', 'sans-serif'],
  adjustFontFallback: 'Arial',
});
