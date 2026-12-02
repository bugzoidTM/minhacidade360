import type { Metadata } from 'next';
import { ProfileEditorScreen } from '../../../../../../components/AccountScreens';
import { explorerFor } from '../../../../../../lib/explorer';

export const metadata: Metadata = { title: 'Editar perfil da empresa' };

export default async function EditarPerfilPage({
  params,
}: {
  params: Promise<{ cidade: string; slug: string }>;
}) {
  const { cidade, slug } = await params;
  return (
    <>
      <p>
        <a href="/conta">← Minha conta</a>
      </p>
      <h1>Editar perfil da empresa</h1>
      <ProfileEditorScreen
        city={cidade}
        slug={slug}
        explorer={explorerFor(cidade, process.env.MC_EXPLORER_CIDADES, slug)}
      />
    </>
  );
}
