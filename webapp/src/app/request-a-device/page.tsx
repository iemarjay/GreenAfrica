import type { Metadata } from 'next';
import Link from 'next/link';
import DeviceRequestForm from '@/components/shared/DeviceRequestForm';

export const metadata: Metadata = {
  title: 'Request a recycling machine | GreenAfrica',
  description:
    'Universities, gyms, malls, offices, transport hubs and event venues can request a GreenAfrica reverse vending machine for their site.',
};

/**
 * Public, signed-out page for venues asking for a machine.
 *
 * This form used to live in a modal on the app's marketing home page. That
 * page is gone, so without this route the request would have nowhere to go
 * and the only option left would be the mailto: on greenafrica.earth.
 *
 * It writes to the same Firestore `deviceRequests` collection as before, so
 * existing requests and any tooling that reads them are unaffected.
 */
export default function RequestADevicePage() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-primary-50 to-white flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="font-display font-bold text-3xl text-primary-800 mb-2">
            Request a machine
          </h1>
          <p className="text-gray-600">
            Tell us where you&apos;d like a GreenAfrica station and we&apos;ll be in touch.
          </p>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6">
          <DeviceRequestForm />
        </div>

        <p className="mt-6 text-center text-sm text-gray-500">
          Already recycling with us?{' '}
          <Link href="/login" className="text-primary-600 hover:text-primary-700">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
