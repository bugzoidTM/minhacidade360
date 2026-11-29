/* eslint-disable @typescript-eslint/no-explicit-any -- respostas JSON de teste sem esquema */
/**
 * MODERAÇÃO E PERFIL (migração 0015): edição auditável do dono, despublicação imediata, correções e denúncias.
 * Cada regra é provada no BANCO, com o papel de runtime e a identidade da sessão (como a API faz).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInSession, type SqlExecutor } from '../src';
import { createTestDb, type TestDb } from '../src/testing';
import { buildWorld, type World } from './fixtures';

let t: TestDb;
let w: World;

const as = <T>(userId: string | null, fn: (tx: SqlExecutor) => Promise<T>, mfa = false) =>
  runInSession(t.db, { userId, mfa }, fn, { commit: true });
const owner = async (sql: string, params: unknown[] = []) =>
  (await t.db.query<Record<string, any>>(sql, params)).rows;

let seq = 0;
async function newUser(label: string): Promise<string> {
  return (
    await owner(`INSERT INTO mc.users (email, display_name) VALUES ($1, $2) RETURNING id`, [
      `${label}-${++seq}@exemplo.test`,
      label,
    ])
  )[0]!.id;
}
/** Empresa PÚBLICA na cidade vizinha (a única pública do mundo de teste). */
async function newBusiness(label: string): Promise<string> {
  const id = (
    await owner(
      `INSERT INTO mc.businesses (city_id, name, slug, status, source) VALUES ($1, $2, $3, 'importado', 'sintetico') RETURNING id`,
      [w.cities.neighbor, `Empresa ${label}`, `mod-${label}-${++seq}`],
    )
  )[0]!.id as string;
  await owner(
    `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary) VALUES ($1, $2, $3, true)`,
    [id, w.cities.neighbor, w.categories.alimentacao],
  );
  await owner(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [id]);
  await owner(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [id]);
  return id;
}
/** Dono verificado de uma empresa (o vínculo que a reivindicação aprovada cria). */
async function newOwnerOf(business: string, label = 'dono'): Promise<string> {
  const u = await newUser(label);
  await owner(
    `INSERT INTO mc.memberships (user_id, role, city_id, business_id) VALUES ($1, 'proprietario', $2, $3)`,
    [u, w.cities.neighbor, business],
  );
  return u;
}

const update = (
  u: string | null,
  business: string,
  p: { description?: string | null; contacts?: unknown; hours?: unknown },
) =>
  as(
    u,
    async (tx) =>
      (
        await tx.query<{ r: string[] }>(
          'SELECT mc.profile_update($1, $2, $3::jsonb, $4::jsonb) AS r',
          [
            business,
            p.description ?? null,
            p.contacts === undefined ? null : JSON.stringify(p.contacts),
            p.hours === undefined ? null : JSON.stringify(p.hours),
          ],
        )
      ).rows[0]!.r,
  );
const history = (business: string) =>
  owner(
    `SELECT kind, field, actor_role, old_value, new_value, reason, report_id FROM mc.business_history WHERE business_id = $1 ORDER BY id`,
    [business],
  );
const statusOf = async (id: string) =>
  (await owner('SELECT status::text s FROM mc.businesses WHERE id = $1', [id]))[0]!.s as string;
const isPublic = (id: string) =>
  runInSession(
    t.db,
    { userId: null },
    async (tx) =>
      (await tx.query('SELECT 1 FROM mc.v_public_businesses WHERE id = $1', [id])).rows.length ===
      1,
  );

const contact = (channel: string, value: string, visibility = 'publica') => ({
  channel,
  value,
  visibility,
});
const hour = (weekday: number, opens: string, closes: string) => ({ weekday, opens, closes });

beforeAll(async () => {
  t = await createTestDb();
  w = await buildWorld(t.db);
}, 180_000);
afterAll(async () => t.close());

describe('edição do perfil pelo dono', () => {
  it('muda descrição, contatos e horários; fica ANTES/DEPOIS no histórico e a trilha geral não guarda valores', async () => {
    const b = await newBusiness('edicao');
    const o = await newOwnerOf(b);
    const changed = await update(o, b, {
      description: '  Padaria de bairro desde 1998.  ',
      contacts: [
        contact('telefone', '73999990001'),
        contact('email', 'contato-secreto@exemplo.test', 'privada'),
      ],
      hours: [hour(1, '07:00', '18:00'), hour(2, '07:00', '18:00')],
    });
    expect(changed.sort()).toEqual(['contatos', 'descricao', 'horarios']);

    const row = (await owner('SELECT description FROM mc.businesses WHERE id = $1', [b]))[0]!;
    expect(row.description).toBe('Padaria de bairro desde 1998.');
    const contacts = await owner(
      `SELECT channel::text c, value, visibility::text v, source, verified_at IS NOT NULL AS ver FROM mc.business_contacts WHERE business_id = $1 ORDER BY channel::text`,
      [b],
    );
    expect(contacts).toEqual([
      {
        c: 'email',
        value: 'contato-secreto@exemplo.test',
        v: 'privada',
        source: 'comerciante',
        ver: true,
      },
      { c: 'telefone', value: '73999990001', v: 'publica', source: 'comerciante', ver: true },
    ]);
    const hours = await owner(
      `SELECT weekday, to_char(opens, 'HH24:MI') o, to_char(closes, 'HH24:MI') c, source FROM mc.business_hours WHERE business_id = $1 ORDER BY weekday`,
      [b],
    );
    expect(hours).toEqual([
      { weekday: 1, o: '07:00', c: '18:00', source: 'comerciante' },
      { weekday: 2, o: '07:00', c: '18:00', source: 'comerciante' },
    ]);

    const h = await history(b);
    expect(h.map((x) => [x.kind, x.field, x.actor_role])).toEqual([
      ['edicao', 'descricao', 'proprietario'],
      ['edicao', 'contatos', 'proprietario'],
      ['edicao', 'horarios', 'proprietario'],
    ]);
    expect(h[0]!.old_value).toBeNull();
    expect(h[0]!.new_value).toBe('Padaria de bairro desde 1998.');

    const audit = await owner(
      `SELECT action, metadata FROM mc.audit_logs WHERE object_type = 'businesses' AND object_id = $1 AND action = 'perfil_editado'`,
      [b],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]!.metadata.campos.sort()).toEqual(['contatos', 'descricao', 'horarios']);
    expect(JSON.stringify(audit)).not.toMatch(/contato-secreto|73999990001|Padaria de bairro/);
  });

  it('a mudança aparece na superfície pública só no que é público', async () => {
    const b = await newBusiness('publico');
    const o = await newOwnerOf(b);
    await update(o, b, {
      contacts: [
        contact('whatsapp', '73988887777'),
        contact('email', 'so-interno@exemplo.test', 'privada'),
      ],
    });
    const visible = await runInSession(t.db, { userId: null }, async (tx) =>
      (
        await tx.query<{ channel: string }>(
          'SELECT channel::text FROM mc.v_public_contacts WHERE business_id = $1',
          [b],
        )
      ).rows.map((r) => r.channel),
    );
    expect(visible).toEqual(['whatsapp']);
  });

  it('reenviar o mesmo conteúdo não muda nada e não polui o histórico', async () => {
    const b = await newBusiness('igual');
    const o = await newOwnerOf(b);
    const payload = {
      description: 'Texto.',
      contacts: [contact('site', 'https://exemplo.test')],
      hours: [hour(3, '08:00', '12:00')],
    };
    expect((await update(o, b, payload)).length).toBe(3);
    const before = (await history(b)).length;
    expect(await update(o, b, payload)).toEqual([]);
    expect((await history(b)).length).toBe(before);
  });

  it('trocar um contato apaga o antigo e registra os dois lados; mudar só a visibilidade atualiza a linha', async () => {
    const b = await newBusiness('troca');
    const o = await newOwnerOf(b);
    await update(o, b, { contacts: [contact('telefone', '7311110000')] });
    await update(o, b, { contacts: [contact('telefone', '7322220000')] });
    expect(
      (await owner('SELECT value FROM mc.business_contacts WHERE business_id = $1', [b])).map(
        (r) => r.value,
      ),
    ).toEqual(['7322220000']);
    await update(o, b, { contacts: [contact('telefone', '7322220000', 'privada')] });
    expect(
      (
        await owner('SELECT visibility::text v FROM mc.business_contacts WHERE business_id = $1', [
          b,
        ])
      )[0]!.v,
    ).toBe('privada');
    const trail = (await history(b)).filter((x) => x.field === 'contatos');
    expect(trail).toHaveLength(3);
    expect(trail[1]!.old_value).toEqual([
      { channel: 'telefone', value: '7311110000', visibility: 'publica' },
    ]);
    expect(trail[1]!.new_value).toEqual([
      { channel: 'telefone', value: '7322220000', visibility: 'publica' },
    ]);
  });

  it('apagar a descrição (texto em branco) e esvaziar a lista de contatos são mudanças válidas', async () => {
    const b = await newBusiness('esvazia');
    const o = await newOwnerOf(b);
    await update(o, b, {
      description: 'Algo.',
      contacts: [contact('site', 'https://a.test')],
      hours: [hour(1, '08:00', '09:00')],
    });
    expect((await update(o, b, { description: '   ', contacts: [], hours: [] })).sort()).toEqual([
      'contatos',
      'descricao',
      'horarios',
    ]);
    expect(
      (await owner('SELECT description FROM mc.businesses WHERE id = $1', [b]))[0]!.description,
    ).toBeNull();
    expect(
      await owner('SELECT 1 FROM mc.business_contacts WHERE business_id = $1', [b]),
    ).toHaveLength(0);
  });

  it('só quem pode editar: anônimo, estranho, dono de OUTRA empresa e moderação de outra cidade são barrados', async () => {
    const b = await newBusiness('barreira');
    const other = await newBusiness('outra');
    const otherOwner = await newOwnerOf(other);
    await expect(update(null, b, { description: 'x' })).rejects.toThrow('perfil:nao_autenticado');
    await expect(update(w.users.consumer, b, { description: 'x' })).rejects.toThrow(
      'perfil:sem_permissao',
    );
    await expect(update(otherOwner, b, { description: 'x' })).rejects.toThrow(
      'perfil:sem_permissao',
    );
    await expect(update(w.users.modTdf, b, { description: 'x' })).rejects.toThrow(
      'perfil:sem_permissao',
    );
    await expect(update(w.users.collabA1, b, { description: 'x' })).rejects.toThrow(
      'perfil:sem_permissao',
    );
    expect(await history(b)).toHaveLength(0);
  });

  it('validações: tamanho, quantidade, canal, duplicidade, formato de horário', async () => {
    const b = await newBusiness('valida');
    const o = await newOwnerOf(b);
    await expect(update(o, b, { description: 'x'.repeat(601) })).rejects.toThrow(
      'perfil:descricao_longa',
    );
    const many = Array.from({ length: 9 }, (_, i) => contact('telefone', `73900000${i}`));
    await expect(update(o, b, { contacts: many })).rejects.toThrow('perfil:contatos_invalidos');
    await expect(update(o, b, { contacts: [contact('telegram', '@x')] })).rejects.toThrow(
      'perfil:contatos_invalidos',
    );
    await expect(update(o, b, { contacts: [contact('telefone', '1', 'secreta')] })).rejects.toThrow(
      'perfil:contatos_invalidos',
    );
    await expect(update(o, b, { contacts: [contact('telefone', '   ')] })).rejects.toThrow(
      'perfil:contatos_invalidos',
    );
    await expect(
      update(o, b, {
        contacts: [contact('telefone', '73911'), contact('telefone', ' 73911 ', 'privada')],
      }),
    ).rejects.toThrow('perfil:contatos_invalidos');
    await expect(update(o, b, { contacts: { channel: 'telefone' } })).rejects.toThrow(
      'perfil:contatos_invalidos',
    );
    await expect(update(o, b, { hours: [hour(7, '08:00', '18:00')] })).rejects.toThrow(
      'perfil:horarios_invalidos',
    );
    await expect(update(o, b, { hours: [hour(1, '8:00', '18:00')] })).rejects.toThrow(
      'perfil:horarios_invalidos',
    );
    await expect(update(o, b, { hours: [hour(1, '25:00', '18:00')] })).rejects.toThrow(
      'perfil:horarios_invalidos',
    );
    await expect(update(o, b, { hours: [hour(1, '08:00', '08:00')] })).rejects.toThrow(
      'perfil:horarios_invalidos',
    );
    await expect(
      update(o, b, { hours: [hour(1, '08:00', '12:00'), hour(1, '08:00', '13:00')] }),
    ).rejects.toThrow('perfil:horarios_invalidos');
    expect(await history(b)).toHaveLength(0); // nada foi gravado pela metade
  });

  it('é tudo ou nada: um campo inválido desfaz também os válidos do mesmo envio', async () => {
    const b = await newBusiness('atomico');
    const o = await newOwnerOf(b);
    await expect(
      update(o, b, { description: 'Boa descrição', hours: [hour(9, '08:00', '18:00')] }),
    ).rejects.toThrow('perfil:horarios_invalidos');
    expect(
      (await owner('SELECT description FROM mc.businesses WHERE id = $1', [b]))[0]!.description,
    ).toBeNull();
  });

  it('o histórico é só de acréscimo: nem o dono do esquema apaga ou altera', async () => {
    const b = await newBusiness('imutavel');
    await update(await newOwnerOf(b), b, { description: 'Algo.' });
    await expect(
      owner('UPDATE mc.business_history SET reason = $1 WHERE business_id = $2', ['x', b]),
    ).rejects.toThrow('append-only');
    await expect(
      owner('DELETE FROM mc.business_history WHERE business_id = $1', [b]),
    ).rejects.toThrow('append-only');
    await expect(owner('TRUNCATE mc.business_history')).rejects.toThrow('append-only');
  });

  it('o histórico é lido pelo dono e pela moderação da empresa; estranhos e visitantes não veem nada', async () => {
    const b = await newBusiness('leitura');
    const o = await newOwnerOf(b);
    await update(o, b, { description: 'Privado.' });
    const count = (u: string | null) =>
      as(
        u,
        async (tx) =>
          (await tx.query('SELECT 1 FROM mc.business_history WHERE business_id = $1', [b])).rows
            .length,
      );
    expect(await count(o)).toBe(1);
    expect(await count(w.users.modNeighbor)).toBe(1);
    expect(await count(w.users.consumer)).toBe(0);
    expect(await count(w.users.modTdf)).toBe(0);
    expect(await count(null)).toBe(0);
    await expect(
      as(o, (tx) =>
        tx.query(
          `INSERT INTO mc.business_history (business_id, city_id, actor_role, kind) VALUES ($1, $2, 'proprietario', 'edicao')`,
          [b, w.cities.neighbor],
        ),
      ),
    ).rejects.toThrow();
  });

  it('a moderação também edita (fica como "moderacao" e origem manual); de outra cidade, não', async () => {
    const b = await newBusiness('moderacao');
    await update(w.users.modNeighbor, b, { contacts: [contact('telefone', '7333330000')] });
    const h = await history(b);
    expect(h[0]!.actor_role).toBe('moderacao');
    expect(
      (await owner('SELECT source FROM mc.business_contacts WHERE business_id = $1', [b]))[0]!
        .source,
    ).toBe('manual');
    await expect(update(w.users.modTdf, b, { description: 'x' })).rejects.toThrow(
      'perfil:sem_permissao',
    );
  });

  it('perfil suspenso: o dono não edita (só a moderação); arquivado: ninguém', async () => {
    const b = await newBusiness('suspenso-edicao');
    const o = await newOwnerOf(b);
    await as(w.users.modNeighbor, (tx) =>
      tx.query('SELECT mc.business_suspend($1, $2)', [b, 'Denúncia procedente de golpe.']),
    );
    await expect(update(o, b, { description: 'Quero voltar' })).rejects.toThrow(
      'perfil:indisponivel',
    );
    await update(w.users.modNeighbor, b, { description: 'Ajuste da moderação.' });
    await owner(`UPDATE mc.businesses SET status = 'arquivado' WHERE id = $1`, [b]);
    await expect(update(w.users.modNeighbor, b, { description: 'x' })).rejects.toThrow(
      'perfil:indisponivel',
    );
  });
});

describe('despublicação imediata', () => {
  const suspend = (
    u: string | null,
    b: string,
    reason: string | null = 'Dados pessoais expostos no perfil.',
  ) => as(u, (tx) => tx.query('SELECT mc.business_suspend($1, $2)', [b, reason]));
  const reopen = (
    u: string | null,
    b: string,
    reason: string | null = 'Dados removidos e conferidos.',
  ) => as(u, (tx) => tx.query('SELECT mc.business_reopen($1, $2)', [b, reason]));

  it('suspender tira o perfil da superfície pública NA HORA, com motivo no histórico; reabrir devolve', async () => {
    const b = await newBusiness('some');
    expect(await isPublic(b)).toBe(true);
    await suspend(w.users.modNeighbor, b);
    expect(await statusOf(b)).toBe('suspenso');
    expect(await isPublic(b)).toBe(false);
    await reopen(w.users.modNeighbor, b);
    expect(await statusOf(b)).toBe('publicado');
    expect(await isPublic(b)).toBe(true);
    const h = await history(b);
    expect(h.map((x) => [x.kind, x.actor_role, x.reason])).toEqual([
      ['suspensao', 'moderacao', 'Dados pessoais expostos no perfil.'],
      ['reabertura', 'moderacao', 'Dados removidos e conferidos.'],
    ]);
  });

  it('só a moderação da cidade; motivo obrigatório; estados certos', async () => {
    const b = await newBusiness('regras');
    const o = await newOwnerOf(b);
    await expect(suspend(null, b)).rejects.toThrow('moderacao:nao_autenticado');
    await expect(suspend(o, b)).rejects.toThrow('moderacao:sem_permissao');
    await expect(suspend(w.users.consumer, b)).rejects.toThrow('moderacao:sem_permissao');
    await expect(suspend(w.users.modTdf, b)).rejects.toThrow('moderacao:sem_permissao');
    await expect(suspend(w.users.modNeighbor, b, 'curto')).rejects.toThrow(
      'moderacao:motivo_obrigatorio',
    );
    await expect(suspend(w.users.modNeighbor, b, null)).rejects.toThrow(
      'moderacao:motivo_obrigatorio',
    );
    await expect(reopen(w.users.modNeighbor, b)).rejects.toThrow('moderacao:nao_suspensa');
    await suspend(w.users.modNeighbor, b);
    await expect(suspend(w.users.modNeighbor, b)).rejects.toThrow('moderacao:nao_publicada');
    await expect(reopen(o, b)).rejects.toThrow('moderacao:sem_permissao');
    await expect(reopen(w.users.modNeighbor, b, 'curto')).rejects.toThrow(
      'moderacao:motivo_obrigatorio',
    );
    await expect(
      suspend(w.users.modNeighbor, '00000000-0000-4000-8000-000000000000'),
    ).rejects.toThrow('moderacao:nao_encontrado');
  });

  it('a mudança de status entra na trilha geral', async () => {
    const b = await newBusiness('trilha');
    await suspend(w.users.modNeighbor, b);
    const audit = await owner(
      `SELECT metadata FROM mc.audit_logs WHERE object_type = 'businesses' AND object_id = $1 AND metadata ? 'status'`,
      [b],
    );
    expect(JSON.stringify(audit)).toContain('suspenso');
  });
});

describe('correções sugeridas', () => {
  const create = (
    u: string | null,
    b: string,
    field = 'contato',
    proposed = 'O telefone certo é 73 3000-0000',
    note: string | null = null,
  ) =>
    as(
      u,
      async (tx) =>
        (
          await tx.query<{ id: string }>('SELECT mc.correction_create($1, $2, $3, $4) AS id', [
            b,
            field,
            proposed,
            note,
          ])
        ).rows[0]!.id,
    );
  const decide = (u: string | null, id: string, accept: boolean, reason: string | null = null) =>
    as(u, (tx) => tx.query('SELECT mc.correction_decide($1, $2, $3)', [id, accept, reason]));

  it('qualquer pessoa autenticada sugere; a sugestão nasce aberta e a trilha não guarda o texto', async () => {
    const b = await newBusiness('corr');
    const id = await create(
      w.users.consumer,
      b,
      'contato',
      'Meu CPF 123.456.789-09 está no cadastro',
      'detalhe sigiloso',
    );
    const row = (await owner('SELECT status, field FROM mc.corrections WHERE id = $1', [id]))[0]!;
    expect(row).toEqual({ status: 'aberta', field: 'contato' });
    const audit = JSON.stringify(
      await owner(
        `SELECT metadata FROM mc.audit_logs WHERE object_type = 'corrections' AND object_id = $1`,
        [id],
      ),
    );
    expect(audit).toContain('aberta');
    expect(audit).not.toMatch(/CPF|123\.456|sigiloso/);
  });

  it('exige login, empresa pública e campo válido; quem edita o perfil edita direto', async () => {
    const b = await newBusiness('corr-regras');
    await expect(create(null, b)).rejects.toThrow('correcao:nao_autenticado');
    await expect(create(w.users.consumer, w.biz.N2)).rejects.toThrow(
      'correcao:empresa_indisponivel',
    ); // importado
    await expect(create(w.users.consumer, w.biz.A1)).rejects.toThrow(
      'correcao:empresa_indisponivel',
    ); // cidade em preparação
    await expect(create(w.users.consumer, b, 'preco')).rejects.toThrow('correcao:campo_invalido');
    await expect(create(w.users.consumer, b, 'nome', 'a')).rejects.toThrow(
      'correcao:texto_invalido',
    );
    await expect(create(w.users.consumer, b, 'nome', 'x'.repeat(501))).rejects.toThrow(
      'correcao:texto_invalido',
    );
    await expect(create(await newOwnerOf(b), b)).rejects.toThrow('correcao:edite_direto');
    await expect(create(w.users.modNeighbor, b)).rejects.toThrow('correcao:edite_direto');
  });

  it('limites antiabuso: uma aberta por campo, 3 por empresa, 10 por pessoa, 30 por empresa', async () => {
    const b = await newBusiness('corr-limites');
    const u = await newUser('sugeridor');
    await create(u, b, 'nome', 'Nome certo é Padaria X');
    await expect(create(u, b, 'nome', 'Outro nome ainda')).rejects.toThrow('correcao:ja_aberta');
    await create(u, b, 'endereco', 'Rua A, 10');
    await create(u, b, 'contato', 'Telefone novo 7300');
    await expect(create(u, b, 'horario', 'Abre às 7h')).rejects.toThrow(
      'correcao:limite_empresa_usuario',
    );

    const heavy = await newUser('pesado');
    for (let i = 0; i < 4; i++) {
      const biz = await newBusiness(`pesado${i}`);
      // 3 + 3 + 3 + 1 = 10 abertas no total
      for (const f of i === 3 ? ['nome'] : ['nome', 'endereco', 'contato'])
        await create(heavy, biz, f);
    }
    await expect(create(heavy, await newBusiness('pesado-extra'), 'nome')).rejects.toThrow(
      'correcao:limite_usuario',
    );

    const crowded = await newBusiness('corr-lotada');
    for (let i = 0; i < 10; i++) {
      const p = await newUser(`lote${i}`);
      for (const f of ['nome', 'endereco', 'contato']) await create(p, crowded, f);
    }
    await expect(create(await newUser('lote-extra'), crowded, 'nome')).rejects.toThrow(
      'correcao:limite_empresa',
    );
  });

  it('a moderação da cidade decide; aceitar não pede motivo, rejeitar exige; ninguém decide duas vezes', async () => {
    const b = await newBusiness('corr-decide');
    const a = await create(w.users.consumer, b, 'nome', 'Padaria Estrela Nova');
    await expect(decide(w.users.consumer, a, true)).rejects.toThrow('correcao:sem_permissao');
    await expect(decide(w.users.modTdf, a, true)).rejects.toThrow('correcao:sem_permissao');
    await expect(decide(null, a, true)).rejects.toThrow('correcao:sem_permissao');
    await expect(decide(w.users.modNeighbor, a, false, 'curto')).rejects.toThrow(
      'correcao:motivo_obrigatorio',
    );
    await decide(w.users.modNeighbor, a, true);
    expect(
      (await owner('SELECT status, decided_by FROM mc.corrections WHERE id = $1', [a]))[0],
    ).toEqual({ status: 'aceita', decided_by: w.users.modNeighbor });
    await expect(decide(w.users.modNeighbor, a, false, 'Motivo bem explicado.')).rejects.toThrow(
      'correcao:ja_decidida',
    );

    const r = await create(w.users.consumer, b, 'contato', 'Telefone: 7300');
    await decide(w.users.modNeighbor, r, false, 'Não conseguimos confirmar este telefone.');
    const row = (
      await owner('SELECT status, decision_reason FROM mc.corrections WHERE id = $1', [r])
    )[0]!;
    expect(row).toEqual({
      status: 'rejeitada',
      decision_reason: 'Não conseguimos confirmar este telefone.',
    });
  });

  it('não decide a própria sugestão (mesmo que ganhe o papel depois)', async () => {
    const b = await newBusiness('corr-propria');
    const u = await newUser('futuro-moderador');
    const id = await create(u, b, 'nome', 'Nome novo da empresa');
    await owner(
      `INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`,
      [u, w.cities.neighbor],
    );
    await expect(decide(u, id, true)).rejects.toThrow('correcao:propria');
  });

  it('só o autor cancela, e só enquanto aberta', async () => {
    const b = await newBusiness('corr-cancela');
    const id = await create(w.users.consumer, b, 'horario', 'Abre às 7h');
    await expect(
      as(w.users.ownerA2, (tx) => tx.query('SELECT mc.correction_cancel($1)', [id])),
    ).rejects.toThrow('correcao:nao_encontrada');
    await as(w.users.consumer, (tx) => tx.query('SELECT mc.correction_cancel($1)', [id]));
    expect((await owner('SELECT status FROM mc.corrections WHERE id = $1', [id]))[0]!.status).toBe(
      'cancelada',
    );
    await expect(
      as(w.users.consumer, (tx) => tx.query('SELECT mc.correction_cancel($1)', [id])),
    ).rejects.toThrow('correcao:nao_encontrada');
    await expect(decide(w.users.modNeighbor, id, true)).rejects.toThrow('correcao:ja_decidida');
  });

  it('listas: a pessoa vê as suas (sem dados de terceiros); a fila é da moderação da cidade, com quem sugeriu', async () => {
    const b = await newBusiness('corr-lista');
    const u = await newUser('autor-lista');
    await create(u, b, 'nome', 'Nome certo');
    const mine = await as(
      u,
      async (tx) =>
        (
          await tx.query<Record<string, any>>(
            `SELECT * FROM mc.correction_list('mine', NULL, NULL, 50, NULL, NULL)`,
          )
        ).rows,
    );
    expect(mine).toHaveLength(1);
    expect(mine[0]!.requester_email).toBeNull();
    const queue = await as(
      w.users.modNeighbor,
      async (tx) =>
        (
          await tx.query<Record<string, any>>(
            `SELECT * FROM mc.correction_list('queue', $1, 'aberta', 100, NULL, NULL)`,
            [w.cities.neighbor],
          )
        ).rows,
    );
    expect(
      queue.some((r) => r.business_id === b && r.requester_email?.startsWith('autor-lista')),
    ).toBe(true);
    await expect(
      as(w.users.consumer, (tx) =>
        tx.query(`SELECT * FROM mc.correction_list('queue', $1, NULL, 10, NULL, NULL)`, [
          w.cities.neighbor,
        ]),
      ),
    ).rejects.toThrow('correcao:sem_permissao');
    await expect(
      as(w.users.modTdf, (tx) =>
        tx.query(`SELECT * FROM mc.correction_list('queue', $1, NULL, 10, NULL, NULL)`, [
          w.cities.neighbor,
        ]),
      ),
    ).rejects.toThrow('correcao:sem_permissao');
    await expect(
      as(u, (tx) =>
        tx.query(`SELECT * FROM mc.correction_list('todas', NULL, NULL, 10, NULL, NULL)`),
      ),
    ).rejects.toThrow('correcao:escopo_invalido');
  });

  it('as tabelas não aceitam escrita direta do papel de runtime nem leitura alheia', async () => {
    const b = await newBusiness('corr-rls');
    const id = await create(w.users.consumer, b);
    await expect(
      as(w.users.consumer, (tx) =>
        tx.query(`UPDATE mc.corrections SET status = 'aceita' WHERE id = $1`, [id]),
      ),
    ).rejects.toThrow();
    await expect(
      as(w.users.consumer, (tx) =>
        tx.query(
          `INSERT INTO mc.corrections (business_id, city_id, user_id, field, proposed) VALUES ($1, $2, $3, 'nome', 'abc')`,
          [b, w.cities.neighbor, w.users.consumer],
        ),
      ),
    ).rejects.toThrow();
    const stranger = await as(
      w.users.ownerA2,
      async (tx) =>
        (await tx.query('SELECT 1 FROM mc.corrections WHERE id = $1', [id])).rows.length,
    );
    expect(stranger).toBe(0);
  });
});

describe('denúncias', () => {
  const report = (
    u: string | null,
    b: string,
    reason = 'empresa_inexistente',
    details: string | null = null,
  ) =>
    as(
      u,
      async (tx) =>
        (
          await tx.query<{ id: string }>('SELECT mc.report_create($1, $2, $3) AS id', [
            b,
            reason,
            details,
          ])
        ).rows[0]!.id,
    );
  const decide = (
    u: string | null,
    id: string,
    valid: boolean,
    reason: string | null = 'Conferido pela moderação.',
    suspend = false,
  ) =>
    as(u, (tx) =>
      tx.query('SELECT mc.report_decide($1, $2, $3, $4)', [id, valid, reason, suspend]),
    );

  it('denuncia-se com um motivo da lista; "outro" exige explicação; a trilha não guarda o texto', async () => {
    const b = await newBusiness('den');
    await expect(report(w.users.consumer, b, 'porque sim')).rejects.toThrow(
      'denuncia:motivo_invalido',
    );
    await expect(report(w.users.consumer, b, 'outro', 'curto')).rejects.toThrow(
      'denuncia:detalhes_invalidos',
    );
    await expect(report(w.users.consumer, b, 'golpe_fraude', 'x'.repeat(501))).rejects.toThrow(
      'denuncia:detalhes_invalidos',
    );
    const id = await report(
      w.users.consumer,
      b,
      'dados_pessoais',
      'Mostra o CPF 123.456.789-09 do dono',
    );
    const audit = JSON.stringify(
      await owner(
        `SELECT metadata FROM mc.audit_logs WHERE object_type = 'reports' AND object_id = $1`,
        [id],
      ),
    );
    expect(audit).toContain('dados_pessoais');
    expect(audit).not.toMatch(/CPF|123\.456/);
  });

  it('exige login e empresa pública; dono e moderação não denunciam a própria empresa', async () => {
    const b = await newBusiness('den-regras');
    await expect(report(null, b)).rejects.toThrow('denuncia:nao_autenticado');
    await expect(report(w.users.consumer, w.biz.N2)).rejects.toThrow(
      'denuncia:empresa_indisponivel',
    );
    await expect(report(await newOwnerOf(b), b)).rejects.toThrow('denuncia:propria_empresa');
    await expect(report(w.users.modNeighbor, b)).rejects.toThrow('denuncia:propria_empresa');
  });

  it('antiabuso: uma aberta por pessoa e empresa, 5 por pessoa, 50 por empresa', async () => {
    const b = await newBusiness('den-limites');
    const u = await newUser('denunciante');
    await report(u, b);
    await expect(report(u, b, 'golpe_fraude')).rejects.toThrow('denuncia:ja_aberta');
    for (let i = 0; i < 4; i++) await report(u, await newBusiness(`d${i}`));
    await expect(report(u, await newBusiness('d-extra'))).rejects.toThrow(
      'denuncia:limite_usuario',
    );

    const crowded = await newBusiness('den-lotada');
    for (let i = 0; i < 50; i++) await report(await newUser(`massa${i}`), crowded);
    await expect(report(await newUser('massa-extra'), crowded)).rejects.toThrow(
      'denuncia:limite_empresa',
    );
  });

  it('muitas denúncias NÃO suspendem sozinhas: viram prioridade para a moderação decidir', async () => {
    const b = await newBusiness('den-massa');
    for (let i = 0; i < 4; i++)
      await report(await newUser(`rival${i}`), b, i === 0 ? 'golpe_fraude' : 'conteudo_ofensivo');
    expect(await statusOf(b)).toBe('publicado');
    expect(await isPublic(b)).toBe(true);
    const queue = await as(
      w.users.modNeighbor,
      async (tx) =>
        (
          await tx.query<Record<string, any>>(
            `SELECT * FROM mc.report_list('queue', $1, 'aberta', 100, NULL, NULL)`,
            [w.cities.neighbor],
          )
        ).rows,
    );
    const mine = queue.filter((r) => r.business_id === b);
    expect(mine).toHaveLength(4);
    expect(mine.every((r) => r.open_for_business === 4)).toBe(true);
    expect(mine.filter((r) => r.priority)).toHaveLength(1); // só golpe/dados pessoais são prioridade
  });

  it('procedente com suspensão tira o perfil do ar na mesma transação e liga a denúncia ao histórico', async () => {
    const b = await newBusiness('den-suspende');
    const id = await report(w.users.consumer, b, 'golpe_fraude');
    await expect(decide(w.users.consumer, id, true)).rejects.toThrow('denuncia:sem_permissao');
    await expect(decide(w.users.modTdf, id, true)).rejects.toThrow('denuncia:sem_permissao');
    await expect(decide(w.users.modNeighbor, id, true, 'curto')).rejects.toThrow(
      'denuncia:motivo_obrigatorio',
    );
    await expect(
      decide(w.users.modNeighbor, id, false, 'Sem fundamento algum.', true),
    ).rejects.toThrow('denuncia:suspender_exige_procedente');
    expect(await isPublic(b)).toBe(true); // nada pela metade
    await decide(w.users.modNeighbor, id, true, 'Golpe confirmado pela moderação.', true);
    expect(await isPublic(b)).toBe(false);
    const rep = (
      await owner('SELECT status, suspended, decided_by FROM mc.reports WHERE id = $1', [id])
    )[0]!;
    expect(rep).toEqual({ status: 'procedente', suspended: true, decided_by: w.users.modNeighbor });
    expect((await history(b))[0]).toMatchObject({
      kind: 'suspensao',
      report_id: id,
      reason: 'Golpe confirmado pela moderação.',
    });
    await expect(decide(w.users.modNeighbor, id, false)).rejects.toThrow('denuncia:ja_decidida');
  });

  it('improcedente mantém o perfil no ar; procedente sem suspender também', async () => {
    const b = await newBusiness('den-improcede');
    const a = await report(await newUser('d1'), b, 'conteudo_ofensivo');
    const c = await report(await newUser('d2'), b, 'duplicada');
    await decide(w.users.modNeighbor, a, false, 'Não há conteúdo ofensivo no perfil.');
    await decide(w.users.modNeighbor, c, true, 'Duplicada: já corrigida pela moderação.');
    expect(await statusOf(b)).toBe('publicado');
    expect((await owner('SELECT status, suspended FROM mc.reports WHERE id = $1', [a]))[0]).toEqual(
      { status: 'improcedente', suspended: false },
    );
    expect((await owner('SELECT status, suspended FROM mc.reports WHERE id = $1', [c]))[0]).toEqual(
      { status: 'procedente', suspended: false },
    );
  });

  it('suspender pela denúncia de uma empresa JÁ suspensa não repete a suspensão', async () => {
    const b = await newBusiness('den-ja-suspensa');
    const a = await report(await newUser('e1'), b, 'golpe_fraude');
    const c = await report(await newUser('e2'), b, 'golpe_fraude');
    await decide(w.users.modNeighbor, a, true, 'Golpe confirmado pela moderação.', true);
    await decide(w.users.modNeighbor, c, true, 'Mesma situação, perfil já suspenso.', true);
    expect((await history(b)).filter((x) => x.kind === 'suspensao')).toHaveLength(1);
  });

  it('não decide a própria denúncia (mesmo que ganhe o papel depois)', async () => {
    const b = await newBusiness('den-propria');
    const u = await newUser('futuro-moderador2');
    const id = await report(u, b);
    await owner(
      `INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`,
      [u, w.cities.neighbor],
    );
    await expect(decide(u, id, true)).rejects.toThrow('denuncia:propria');
  });

  it('quem denuncia vê só a situação (sem a nota interna); a fila é da moderação, com quem denunciou', async () => {
    const b = await newBusiness('den-lista');
    const u = await newUser('autor-den');
    const id = await report(u, b, 'dados_pessoais', 'Telefone pessoal exposto');
    await decide(w.users.modNeighbor, id, true, 'Removido o telefone pessoal do perfil.');
    const mine = await as(
      u,
      async (tx) =>
        (
          await tx.query<Record<string, any>>(
            `SELECT * FROM mc.report_list('mine', NULL, NULL, 50, NULL, NULL)`,
          )
        ).rows,
    );
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      status: 'procedente',
      details: null,
      decision_reason: null,
      reporter_email: null,
    });
    const queue = await as(
      w.users.modNeighbor,
      async (tx) =>
        (
          await tx.query<Record<string, any>>(
            `SELECT * FROM mc.report_list('queue', $1, 'procedente', 100, NULL, NULL)`,
            [w.cities.neighbor],
          )
        ).rows,
    );
    const hit = queue.find((r) => r.id === id)!;
    expect(hit.reporter_email).toMatch(/^autor-den/);
    expect(hit.details).toBe('Telefone pessoal exposto');
    await expect(
      as(w.users.consumer, (tx) =>
        tx.query(`SELECT * FROM mc.report_list('queue', $1, NULL, 10, NULL, NULL)`, [
          w.cities.neighbor,
        ]),
      ),
    ).rejects.toThrow('denuncia:sem_permissao');
    await expect(
      as(w.users.modTdf, (tx) =>
        tx.query(`SELECT * FROM mc.report_list('queue', $1, NULL, 10, NULL, NULL)`, [
          w.cities.neighbor,
        ]),
      ),
    ).rejects.toThrow('denuncia:sem_permissao');
  });

  it('paginação por cursor da fila não repete nem perde denúncias', async () => {
    const b = await newBusiness('den-paginas');
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push(await report(await newUser(`pg${i}`), b));
    const seen: string[] = [];
    let after: { at: string; id: string } | null = null;
    for (let page = 0; page < 500; page++) {
      const rows: Record<string, any>[] = await as(
        w.users.modNeighbor,
        async (tx) =>
          (
            await tx.query<Record<string, any>>(
              `SELECT * FROM mc.report_list('queue', $1, 'aberta', 2, $2::timestamptz, $3::uuid)`,
              [w.cities.neighbor, after?.at ?? null, after?.id ?? null],
            )
          ).rows,
      );
      if (rows.length === 0) break;
      seen.push(...rows.map((r) => r.id as string));
      const last = rows.at(-1)!;
      after = { at: last.cursor_at as string, id: last.id as string };
    }
    expect(new Set(seen).size).toBe(seen.length);
    for (const id of ids) expect(seen).toContain(id);
  });
});

describe('integridade geral da 0015', () => {
  it('todas as tabelas novas têm RLS ligada e o papel de runtime não executa funções internas', async () => {
    const rls = await owner(
      `SELECT relname, relrowsecurity FROM pg_class WHERE relnamespace = 'mc'::regnamespace AND relname IN ('business_history', 'corrections', 'reports')`,
    );
    expect(rls.every((r) => r.relrowsecurity)).toBe(true);
    expect(rls).toHaveLength(3);
    const publicExec = await owner(
      `SELECT p.proname FROM pg_proc p WHERE p.pronamespace = 'mc'::regnamespace
          AND p.proname IN ('profile_update','business_suspend','business_reopen','correction_create','correction_cancel','correction_decide','correction_list','report_create','report_decide','report_list')
          AND has_function_privilege('public', p.oid, 'EXECUTE')`,
    );
    expect(publicExec).toEqual([]);
  });

  it('migração 0015 desfaz e refaz sem sobrar objeto', async () => {
    const fresh = await createTestDb({ migrate: false });
    try {
      const { loadMigrations, migrateUp, migrateDown } = await import('../src');
      const all = loadMigrations();
      await migrateUp(fresh.db, all);
      // Desfaz a 0015 e tudo o que veio depois dela (as migrações seguintes dependem das tabelas da 0015).
      await migrateDown(fresh.db, all, {
        steps: all.length - all.findIndex((m) => m.id === '0015'),
      });
      const left = (
        await fresh.db.query<{ n: string }>(
          `SELECT count(*)::text n FROM pg_class WHERE relnamespace = 'mc'::regnamespace AND relname IN ('business_history', 'corrections', 'reports')`,
        )
      ).rows[0]!.n;
      expect(left).toBe('0');
      await migrateUp(fresh.db, all);
    } finally {
      await fresh.close();
    }
  }, 120_000);
});
