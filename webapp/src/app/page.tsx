import { redirect } from 'next/navigation';

/**
 * `/` is not a page. The marketing site lives at greenafrica.earth; this app
 * exists to sign people in, show their points and let them redeem. So the root
 * sends everyone straight to /login.
 *
 * The query string is carried across on purpose. Referral links are shared as
 * `app.greenafrica.earth/?ref=CODE`, and it is /login's ReferralHandler that
 * reads `ref` and stores it for signup - drop the query here and every
 * referral in circulation stops crediting.
 *
 * Reading searchParams makes this route dynamic, which is what we want: a
 * statically prerendered redirect would lose the parameters.
 */
export default async function RootPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const entry of value) query.append(key, entry);
    } else if (value !== undefined) {
      query.append(key, value);
    }
  }

  const search = query.toString();
  redirect(search ? `/login?${search}` : '/login');
}
