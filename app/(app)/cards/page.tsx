import type { Metadata } from 'next';
import { CardsClient } from '@/components/treasurer/cards-client';
import { Locked } from '@/components/treasurer/locked';
import { isPresenter } from '@/lib/treasury/auth';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Gift cards' };

export default async function CardsPage() {
  if (!(await isPresenter())) return <Locked />;
  return (
    <>
      <div className="px-4 lg:px-6"><h1 className="text-2xl font-semibold tracking-tight">Gift cards</h1></div>
      <CardsClient />
    </>
  );
}
