/**
 * CLI do operador para contas (F1-05a). É o caminho de recuperação de conta ENQUANTO não houver e-mail
 * transacional (decisão de orçamento pendente): quem tem acesso ao servidor cria o 1º administrador,
 * redefine senha, remove o 2º fator de quem perdeu o aparelho e revoga sessões.
 *
 *   criar-usuario     --email x --nome "Fulano" [--papel administrador|moderador|financeiro] [--cidade <slug>]
 *   redefinir-senha   --email x
 *   desativar-mfa     --email x          (perdeu o aparelho E os códigos de recuperação)
 *   revogar-sessoes   --email x
 *   limpar-evidencias [--dias 90]   (apaga os documentos de prova de pedidos decididos há mais de N dias)
 *   limpar-registros  [--meses 12]  (retenção, decisão do dono de 29/11/2026: apaga correções/denúncias decididas e
 *                                    histórico de mudanças com mais de N meses — migração 0018)
 *   testar-email      --para x       (manda uma mensagem de teste pelo SMTP configurado; só para endereço do dono)
 *   enviar-confirmacao --email x     (manda à pessoa o link de confirmar e-mail — o mesmo do cadastro)
 *
 * Os dois comandos de e-mail leem MC_SMTP_HOST/PORT/USER, MC_SMTP_PASSWORD_FILE, MC_SMTP_TLS_SERVERNAME,
 * MC_MAIL_FROM e MC_SITE_URL, como a API.
 *
 * A senha NUNCA vai na linha de comando: vem do arquivo apontado por MC_NEW_PASSWORD_FILE (uma linha).
 * Conecta como o dono do esquema (DATABASE_URL_MIGRATOR). Nada de senha, hash ou segredo na saída.
 * Toda ação do operador fica na auditoria (`ator = sistema`, ação `operador_*`).
 */
import { readFileSync } from 'node:fs';
import { createPgExecutor, type SqlExecutor } from '@mc360/db';
import pg from 'pg';
import { issueLink, type MailDeps } from './auth/email-routes';
import { PASSWORD_MESSAGES, checkPassword, hashPassword } from './auth/password';
import { smtpMailer } from './mail/mailer';

const ROLES = ['administrador', 'moderador', 'financeiro'] as const;
type Role = (typeof ROLES)[number];

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
const need = (args: string[], name: string): string => {
  const v = flag(args, name);
  if (!v) throw new Error(`Faltou ${name}.`);
  return v;
};

function readPassword(): string {
  const file = process.env.MC_NEW_PASSWORD_FILE;
  if (!file) throw new Error('Defina MC_NEW_PASSWORD_FILE (arquivo com a senha, uma linha).');
  return readFileSync(file, 'utf8').replace(/[\r\n]+$/, '');
}

async function userId(db: SqlExecutor, email: string): Promise<string> {
  const r = await db.query<{ id: string }>('SELECT id FROM mc.users WHERE email = $1', [
    email.trim().toLowerCase(),
  ]);
  const id = r.rows[0]?.id;
  if (!id) throw new Error('Usuário não encontrado.');
  return id;
}

/** SMTP a partir do ambiente (mesmas variáveis da API). */
function mailFromEnv(): MailDeps {
  const env = process.env;
  const site = env.MC_SITE_URL?.replace(/\/+$/, '');
  if (!env.MC_SMTP_HOST || !site) throw new Error('Defina MC_SMTP_HOST e MC_SITE_URL.');
  const password =
    env.MC_SMTP_PASSWORD ??
    (env.MC_SMTP_PASSWORD_FILE
      ? readFileSync(env.MC_SMTP_PASSWORD_FILE, 'utf8').replace(/[\r\n]+$/, '')
      : undefined);
  return {
    mailer: smtpMailer({
      host: env.MC_SMTP_HOST,
      port: Number(env.MC_SMTP_PORT ?? '587'),
      user: env.MC_SMTP_USER,
      password,
      tlsServername: env.MC_SMTP_TLS_SERVERNAME,
      from: env.MC_MAIL_FROM ?? 'MinhaCidade360 <nao-responda@nutef.com>',
    }),
    siteUrl: site,
  };
}

const operatorAudit = (db: SqlExecutor, action: string, id: string) =>
  db.query(
    `INSERT INTO mc.audit_logs (actor_kind, action, object_type, object_id)
     VALUES ('sistema', $1, 'usuario', $2)`,
    [action, id],
  );

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const url = process.env.DATABASE_URL_MIGRATOR ?? process.env.DATABASE_URL;
  if (!url) throw new Error('Defina DATABASE_URL_MIGRATOR.');
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  const db = createPgExecutor(pool);
  try {
    if (command === 'criar-usuario') {
      const email = need(args, '--email').trim().toLowerCase();
      const name = need(args, '--nome');
      const role = (flag(args, '--papel') ?? 'administrador') as Role;
      if (!ROLES.includes(role)) throw new Error(`--papel deve ser: ${ROLES.join(', ')}.`);
      const password = readPassword();
      const problem = checkPassword(password, { email, name });
      if (problem) throw new Error(PASSWORD_MESSAGES[problem]);
      let cityId: string | null = null;
      const citySlug = flag(args, '--cidade');
      if (citySlug) {
        const c = await db.query<{ id: string }>('SELECT id FROM mc.cities WHERE slug = $1', [
          citySlug,
        ]);
        cityId = c.rows[0]?.id ?? null;
        if (!cityId) throw new Error('Cidade não encontrada.');
      }
      if (role === 'administrador' && cityId)
        throw new Error('Administrador vale para todas as cidades: não use --cidade.');
      const hash = await hashPassword(password);
      await db.transaction(async (tx) => {
        const created = await tx.query<{ id: string }>(
          'SELECT mc.auth_register($1, $2, $3) AS id',
          [email, name, hash],
        );
        await tx.query(
          `INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, $2::mc.membership_role, $3)`,
          [created.rows[0]!.id, role, cityId],
        );
        await operatorAudit(tx, 'operador_criar_usuario', created.rows[0]!.id);
      });
      console.log(
        `[auth] usuário criado (${role}).` +
          (role === 'moderador'
            ? ' O aplicativo autenticador é opcional para moderador (recomendado).'
            : ' No 1º acesso ele precisará cadastrar o aplicativo autenticador.'),
      );
    } else if (command === 'redefinir-senha') {
      const id = await userId(db, need(args, '--email'));
      const password = readPassword();
      const row = await db.query<{ email: string; display_name: string | null }>(
        'SELECT email, display_name FROM mc.users WHERE id = $1',
        [id],
      );
      const problem = checkPassword(password, {
        email: row.rows[0]!.email,
        name: row.rows[0]!.display_name ?? undefined,
      });
      if (problem) throw new Error(PASSWORD_MESSAGES[problem]);
      const hash = await hashPassword(password);
      await db.transaction(async (tx) => {
        await tx.query('SELECT mc.auth_change_password($1, $2, NULL)', [id, hash]);
        await operatorAudit(tx, 'operador_redefinir_senha', id);
      });
      console.log('[auth] senha redefinida; todas as sessões do usuário foram revogadas.');
    } else if (command === 'desativar-mfa') {
      const id = await userId(db, need(args, '--email'));
      await db.transaction(async (tx) => {
        await tx.query('DELETE FROM mc.user_totp WHERE user_id = $1', [id]);
        await tx.query('DELETE FROM mc.user_recovery_codes WHERE user_id = $1', [id]);
        await tx.query(
          'UPDATE mc.user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
          [id],
        );
        await operatorAudit(tx, 'operador_desativar_mfa', id);
      });
      console.log(
        '[auth] segundo fator removido e sessões revogadas; o usuário cadastra um novo no próximo acesso.',
      );
    } else if (command === 'limpar-evidencias') {
      const days = Number(flag(args, '--dias') ?? '90');
      if (!Number.isInteger(days) || days < 1 || days > 3650)
        throw new Error('--dias deve ser um inteiro entre 1 e 3650.');
      const r = await db.query<{ n: number }>('SELECT mc.claims_purge_evidence($1) AS n', [days]);
      console.log(
        `[auth] documentos de prova apagados: ${r.rows[0]!.n} (pedidos decididos há mais de ${days} dias).`,
      );
    } else if (command === 'revogar-sessoes') {
      const id = await userId(db, need(args, '--email'));
      await db.transaction(async (tx) => {
        await tx.query(
          'UPDATE mc.user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
          [id],
        );
        await operatorAudit(tx, 'operador_revogar_sessoes', id);
      });
      console.log('[auth] sessões revogadas.');
    } else if (command === 'limpar-registros') {
      const months = Number(flag(args, '--meses') ?? '12');
      if (!Number.isInteger(months) || months < 1 || months > 120)
        throw new Error('--meses deve ser um inteiro entre 1 e 120.');
      const r = await db.query<{ r: { correcoes: number; denuncias: number; historico: number } }>(
        'SELECT mc.records_purge($1) AS r',
        [months],
      );
      const x = r.rows[0]!.r;
      console.log(
        `[auth] retenção de ${months} meses: ${x.correcoes} correção(ões), ${x.denuncias} denúncia(s) e ${x.historico} registro(s) de histórico apagados.`,
      );
    } else if (command === 'testar-email') {
      const to = need(args, '--para').trim();
      const mail = mailFromEnv();
      try {
        await mail.mailer.send({
          to,
          subject: 'Teste do e-mail do MinhaCidade360',
          text:
            'Esta é uma mensagem de teste do e-mail do sistema do MinhaCidade360.\n\n' +
            `Site: ${mail.siteUrl}\nEnviada em: ${new Date().toISOString()}\n\n` +
            'Se chegou, o envio está funcionando. Nada precisa ser feito.',
        });
      } finally {
        mail.mailer.close?.();
      }
      console.log('[auth] mensagem de teste entregue ao servidor de e-mail.');
    } else if (command === 'enviar-confirmacao') {
      const email = need(args, '--email').trim().toLowerCase();
      const mail = mailFromEnv();
      const errors: string[] = [];
      try {
        const r = await issueLink(
          db,
          mail,
          { warn: (o: object) => errors.push(String((o as { err?: unknown }).err ?? 'erro')) },
          email,
          'confirmar_email',
          'operador',
        );
        await r.sending;
        if (errors.length > 0) throw new Error(`o envio falhou: ${errors[0]}`);
        console.log(
          r.issued
            ? '[auth] link de confirmação enviado (vale 48 h).'
            : '[auth] nada enviado: conta inexistente ou inativa, e-mail já confirmado, ou limite de 3 links por hora.',
        );
      } finally {
        mail.mailer.close?.();
      }
    } else {
      throw new Error(
        'Uso: auth.js <criar-usuario|redefinir-senha|desativar-mfa|revogar-sessoes|limpar-evidencias|limpar-registros|testar-email|enviar-confirmacao> [opções] (veja o cabeçalho do arquivo)',
      );
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(`[auth] erro: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
