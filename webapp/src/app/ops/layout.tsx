import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'GreenAfrica Ops · Venue collection',
};

export default function OpsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/ops" className="flex items-center gap-2">
            <span className="inline-block h-3 w-3 rounded-full bg-primary-700" />
            <span className="font-semibold">GreenAfrica Ops</span>
            <span className="text-sm text-gray-500">Venue collection</span>
          </Link>
          <nav className="flex items-center gap-5 text-sm">
            <Link href="/ops" className="text-gray-600 hover:text-gray-900">Overview</Link>
            <Link
              href="/ops/pickups/new"
              className="rounded-md bg-primary-700 px-3 py-1.5 font-medium text-white hover:bg-primary-800"
            >
              Record pickup
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  );
}
