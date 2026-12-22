import type { Metadata } from 'next';
import './globals.css';
import { AuthProvider } from '@/lib/auth-context';
import { ToasterHost } from '@/components/layout/toaster-host';

export const metadata: Metadata = {
  title: 'UPshop - Shopee Management Console',
  description: 'Enterprise inventory and sales management system',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="font-body antialiased selection:bg-accent/30">
        <AuthProvider>
          {children}
          <ToasterHost />
        </AuthProvider>
      </body>
    </html>
  );
}
