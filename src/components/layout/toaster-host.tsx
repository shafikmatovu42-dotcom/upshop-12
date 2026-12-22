'use client';

import dynamic from 'next/dynamic';

const Toaster = dynamic(
  () => import('@/components/ui/toaster').then((module) => module.Toaster),
  { ssr: false },
);

export function ToasterHost() {
  return <Toaster />;
}
