import { Console } from '@/components/treasurer/console';
import { Locked } from '@/components/treasurer/locked';
import { isPresenter } from '@/lib/treasury/auth';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: { searchParams: Promise<{ run?: string }> }) {
  if (!(await isPresenter())) return <Locked />;
  const { run } = await searchParams;
  return <Console initialRunId={run && /^run_[\w-]+$/.test(run) ? run : undefined} />;
}
