import { StateBlock } from '@mc360/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ClaimFormScreen } from '../../../../../components/AccountScreens';
import { getProfile } from '../../../../../lib/api';

export const dynamic = 'force-dynamic';
// Tela de ação, não conteúdo: nunca indexa, mesmo com a indexação liberada para o resto do site.
export const metadata: Metadata = {
  title: 'Sou o dono desta empresa',
  robots: { index: false, follow: false },
};

export default async function ReivindicarPage({
  params,
}: {
  params: Promise<{ cidade: string; slug: string }>;
}) {
  const { cidade, slug } = await params;
  let profile: Awaited<ReturnType<typeof getProfile>>;
  try {
    profile = await getProfile(cidade, slug);
  } catch {
    return (
      <main className="mc-container page">
        <StateBlock kind="error" title="Não foi possível carregar a empresa">
          O serviço não respondeu. Tente de novo em instantes.
        </StateBlock>
      </main>
    );
  }
  if (!profile) notFound();
  return (
    <main className="mc-container page">
      <p>
        <a href={`/${profile.city.slug}/empresas/${profile.slug}`}>← Voltar ao perfil</a>
      </p>
      <h1>Sou o dono desta empresa</h1>
      {profile.claim === 'verificado' ? (
        <StateBlock kind="empty" title="Este perfil já tem responsável verificado">
          Se você acredita que isso é um engano, fale com o suporte.
        </StateBlock>
      ) : (
        <ClaimFormScreen city={profile.city.slug} slug={profile.slug} businessName={profile.name} />
      )}
    </main>
  );
}
