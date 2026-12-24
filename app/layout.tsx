import type { Metadata, Viewport } from 'next';
import { Lexend } from 'next/font/google';
import './globals.css';

const font = Lexend({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'DompetKu',
  description: 'Catat uangmu, tanpa ribet.',
  icons: { icon: '/icon-192.png', apple: '/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'DompetKu', statusBarStyle: 'default' },
};

// viewport-fit=cover: layar penuh sampai ke area poni dan garis indikator iPhone
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#FFE11A' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body className={font.className}>{children}</body>
    </html>
  );
}
