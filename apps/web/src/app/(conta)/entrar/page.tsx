import type { Metadata } from 'next';
import { LoginForm } from '../../../components/AuthForms';

export const metadata: Metadata = { title: 'Entrar' };

export default async function EntrarPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  return (
    <>
      <h1>Entrar</h1>
      <LoginForm next={next} />
    </>
  );
}
