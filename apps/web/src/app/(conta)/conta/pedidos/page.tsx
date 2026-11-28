import type { Metadata } from 'next';
import { ClaimsScreen } from '../../../../components/AccountScreens';

export const metadata: Metadata = { title: 'Meus pedidos' };

export default async function PedidosPage({
  searchParams,
}: {
  searchParams: Promise<{ novo?: string }>;
}) {
  const { novo } = await searchParams;
  return (
    <>
      <h1>Meus pedidos</h1>
      <p className="lead">
        Pedidos para assumir o perfil de uma empresa e a decisão da nossa moderação.
      </p>
      <ClaimsScreen justCreated={novo === '1'} />
    </>
  );
}
