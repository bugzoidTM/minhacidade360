import { LinkButton, StateBlock } from '@mc360/ui';

export default function NotFound() {
  return (
    <main className="mc-container page">
      <StateBlock
        kind="empty"
        title="Página não encontrada"
        action={<LinkButton href="/">Voltar ao início</LinkButton>}
      >
        O endereço pode ter mudado ou a página ainda não existe.
      </StateBlock>
    </main>
  );
}
