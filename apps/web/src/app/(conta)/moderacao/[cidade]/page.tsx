import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ModerationScreen } from '../../../../components/AccountScreens';
import { getCity } from '../../../../lib/api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Moderação' };

export default async function ModeracaoPage({ params }: { params: Promise<{ cidade: string }> }) {
  const { cidade } = await params;
  const city = await getCity(cidade).catch(() => null);
  if (!city) notFound();
  return (
    <>
      <h1>Moderação · {city.name}</h1>
      <p className="lead">
        Pedidos para assumir o perfil de empresas. Confira os documentos antes de aprovar; o
        solicitante lê o motivo de uma rejeição.
      </p>
      <ModerationScreen city={city.slug} cityName={city.name} />
    </>
  );
}
