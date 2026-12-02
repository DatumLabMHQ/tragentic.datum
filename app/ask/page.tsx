import type { Metadata } from 'next';
import { AskClient } from '@/components/treasurer/ask-client';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Ask the treasurer', robots: { index: false } };

export default function AskPage() {
  const url = process.env.NOTEBOOK_URL?.trim();
  return <AskClient notebookUrl={url && /^https:\/\//.test(url) ? url : undefined} />;
}
