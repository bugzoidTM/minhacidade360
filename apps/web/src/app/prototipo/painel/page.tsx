import { Button, ChecklistItem, LoadingList, StateBlock } from '@mc360/ui';
import { DEMO_BUSINESSES, findDemo } from '../../../prototype/data';
import { completenessOf } from '../../../prototype/panel';
import { parseScreenState } from '../../../prototype/search';
import { PanelForm } from './PanelForm';

export const metadata = { title: 'Painel do comerciante (protótipo)' };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function PanelPage({ searchParams }: Props) {
  const params = await searchParams;
  const state = parseScreenState(params.estado);
  const wanted = Array.isArray(params.empresa) ? params.empresa[0] : params.empresa;
  const business =
    (wanted ? findDemo(wanted) : undefined) ??
    DEMO_BUSINESSES.find((b) => b.claim === 'verificado' && b.position) ??
    DEMO_BUSINESSES[0]!;
  const completeness = completenessOf(business);

  return (
    <main className="mc-container page">
      <h1>Painel do comerciante</h1>
      <p className="lead">
        Veja o que falta no perfil de <strong>{business.name}</strong> e confira os campos antes de
        salvar.
      </p>

      {state === 'carregando' ? (
        <LoadingList count={2} label="Carregando seu painel" />
      ) : state === 'erro' ? (
        <StateBlock
          kind="error"
          title="Não foi possível abrir o painel"
          action={
            <a className="mc-btn mc-btn--primary" href="/prototipo/painel">
              Tentar de novo
            </a>
          }
        >
          Seus dados não carregaram. Confira sua conexão e tente de novo. Se continuar, avise o
          suporte.
        </StateBlock>
      ) : state === 'vazio' ? (
        <StateBlock
          kind="empty"
          title="Você ainda não tem empresas vinculadas"
          action={
            <Button unavailableReason="A reivindicação de perfil abre na Fase 1.">
              Reivindicar uma empresa
            </Button>
          }
        >
          Para editar um perfil, é preciso comprovar o vínculo com a empresa. Conhecer o CNPJ não
          basta.
        </StateBlock>
      ) : (
        <div className="profile">
          <section className="panel" aria-labelledby="completo">
            <h2 id="completo">Perfil completo em {completeness.percent}%</h2>
            <div
              className="progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={completeness.percent}
              aria-label="Preenchimento do perfil"
            >
              <span style={{ width: `${completeness.percent}%` }} />
            </div>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {completeness.items.map((item) => (
                <ChecklistItem
                  key={item.key}
                  done={item.done}
                  label={item.label}
                  hint={item.done ? undefined : item.hint}
                />
              ))}
            </ul>
          </section>
          <PanelForm
            initial={{ name: business.name, phone: '', description: business.description }}
          />
        </div>
      )}
    </main>
  );
}
