import type { Metadata } from 'next';
import { RegisterForm } from '../../../components/AuthForms';

export const metadata: Metadata = { title: 'Criar conta' };

export default async function CadastrarPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  return (
    <>
      <h1>Criar conta</h1>
      <RegisterForm next={next} />
    </>
  );
}
