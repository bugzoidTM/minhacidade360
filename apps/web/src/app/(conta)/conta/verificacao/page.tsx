import type { Metadata } from 'next';
import { MfaVerifyForm } from '../../../../components/AuthForms';

export const metadata: Metadata = { title: 'Verificação em duas etapas' };

export default async function VerificacaoPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  return (
    <>
      <h1>Verificação em duas etapas</h1>
      <p className="lead">Para proteger a sua conta, confirme que é você.</p>
      <MfaVerifyForm next={next} />
    </>
  );
}
