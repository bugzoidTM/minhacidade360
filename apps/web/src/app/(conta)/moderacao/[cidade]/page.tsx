import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ModerationScreen } from '../../../../components/AccountScreens';
import { getCity } from '../../../../lib/api';
import { explorerFor } from '../../../../lib/explorer';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Moderação' };

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export default async function ModeracaoPage({ params }: { params: Promise<{ cidade: string }> }) {
  const { cidade } = await params;
  if (!SLUG.test(cidade) || cidade.length > 80) notFound();
  // Cidade pública: o servidor já sabe o nome. Cidade em preparação não é pública: quem decide se a pessoa
  // modera (e mostra o nome) é a API, depois do login — a página não revela se a cidade existe.
  const city = await getCity(cidade).catch(() => null);
  return (
    <>
      <h1>Moderação{city ? ` · ${city.name}` : ''}</h1>
      <p className="lead">
        Filas da cidade: candidatos a publicar, duplicidades e, com a cidade aberta, pedidos de
        posse, correções e denúncias. Toda decisão é de uma pessoa e fica registrada.
      </p>
      <ModerationScreen
        city={cidade}
        cityName={city?.name}
        cityPublic={city !== null}
        explorer={explorerFor(cidade, process.env.MC_EXPLORER_CIDADES)}
      />
    </>
  );
}
