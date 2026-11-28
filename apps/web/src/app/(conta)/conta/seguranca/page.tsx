import type { Metadata } from 'next';
import { SecurityScreen } from '../../../../components/AccountScreens';

export const metadata: Metadata = { title: 'Segurança da conta' };

export default async function SegurancaPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  return (
    <>
      <h1>Segurança da conta</h1>
      <SecurityScreen next={next} />
    </>
  );
}
