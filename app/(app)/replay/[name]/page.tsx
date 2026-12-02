import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Console } from '@/components/treasurer/console';
import { Locked } from '@/components/treasurer/locked';
import type { Recording } from '@/components/treasurer/types';
import { isPresenter } from '@/lib/treasury/auth';
import { loadRecording } from '@/lib/treasury/recordings';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Recording' };

export default async function ReplayOne({ params }: { params: Promise<{ name: string }> }) {
  if (!(await isPresenter())) return <Locked />;
  const recording = loadRecording((await params).name);
  if (!recording) notFound();
  return <Console recording={recording as unknown as Recording} />;
}
