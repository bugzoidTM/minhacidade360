/**
 * ISOLAMENTO (F0-02): prova que cada ator só enxerga e altera o que o seu escopo permite.
 * Cada consulta roda como o papel de runtime (mc_app/mc_worker) com a identidade da sessão,
 * exatamente como a API fará. Nenhum teste usa o dono do esquema para consultar.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInSession, type Session, type SqlExecutor } from '../src';
import { createTestDb, type TestDb } from '../src/testing';
import { buildWorld, type World } from './fixtures';

let t: TestDb;
let w: World;

beforeAll(async () => {
  t = await createTestDb();
  w = await buildWorld(t.db);
}, 180_000);
afterAll(async () => t.close());

const as = <T>(session: Session, fn: (tx: SqlExecutor) => Promise<T>) =>
  runInSession(t.db, session, fn);
const col = async (tx: SqlExecutor, sql: string, params: unknown[] = []): Promise<string[]> =>
  (await tx.query<Record<string, string>>(sql, params)).rows
    .map((r) => Object.values(r)[0] as string)
    .sort();

const BUSINESSES = `SELECT slug FROM mc.businesses`;

describe('visitante anônimo', () => {
  const anon: Session = {};

  it('só vê cidades públicas e empresas publicadas em cidade pública', async () => {
    await as(anon, async (tx) => {
      expect(await col(tx, 'SELECT slug FROM mc.cities')).toEqual(['itamaraju']);
      expect(await col(tx, BUSINESSES)).toEqual(['mercado-modelo-n1']);
    });
  });

  it('Teixeira de Freitas (preparação) e a cidade de teste são invisíveis', async () => {
    await as(anon, async (tx) => {
      const { rows } = await tx.query(`SELECT 1 FROM mc.cities WHERE id = ANY($1::uuid[])`, [
        [w.cities.tdf, w.cities.test],
      ]);
      expect(rows).toHaveLength(0);
      const biz = await tx.query(`SELECT 1 FROM mc.businesses WHERE city_id = ANY($1::uuid[])`, [
        [w.cities.tdf, w.cities.test],
      ]);
      expect(biz.rows).toHaveLength(0);
    });
  });

  it('contato e localização privados nunca vazam; os públicos aparecem', async () => {
    await as(anon, async (tx) => {
      expect(await col(tx, 'SELECT value FROM mc.business_contacts')).toEqual(['7300000001']);
      expect(await col(tx, 'SELECT street FROM mc.business_locations')).toEqual([
        'Rua Exemplo, 100',
      ]);
      expect(await col(tx, `SELECT weekday::text FROM mc.business_hours`)).toEqual(['1']);
      expect((await tx.query('SELECT 1 FROM mc.business_categories')).rows).toHaveLength(1);
    });
  });

  it('não enxerga usuários, vínculos, auditoria, proveniência nem supressões', async () => {
    await as(anon, async (tx) => {
      for (const table of [
        'users',
        'memberships',
        'audit_logs',
        'field_provenance',
        'suppressions',
      ]) {
        expect((await tx.query(`SELECT 1 FROM mc.${table}`)).rows, table).toHaveLength(0);
      }
    });
  });

  it('não tem acesso nem ao grant de tabela interna (source_records)', async () => {
    await expect(as(anon, (tx) => tx.query('SELECT 1 FROM mc.source_records'))).rejects.toThrow(
      /permission denied/,
    );
  });

  it('não escreve nada: nem empresa, nem cidade, nem vínculo, nem auditoria', async () => {
    await expect(
      as(anon, (tx) =>
        tx.query(
          `INSERT INTO mc.businesses (city_id, name, slug, source) VALUES ($1, 'Intruso', 'intruso', 'manual')`,
          [w.cities.neighbor],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      as(anon, (tx) =>
        tx.query(
          `INSERT INTO mc.cities (ibge_code, uf, slug, name) VALUES ('2900009','BA','x','X')`,
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      as(anon, (tx) =>
        tx.query(`INSERT INTO mc.audit_logs (action, object_type) VALUES ('x','y')`),
      ),
    ).rejects.toThrow(/permission denied/);
    const upd = await as(anon, (tx) =>
      tx.query(`UPDATE mc.businesses SET name = 'Hackeado' RETURNING id`),
    );
    expect(upd.rows).toHaveLength(0);
  });
});

describe('moderador de Teixeira de Freitas', () => {
  const mod = (): Session => ({ userId: w.users.modTdf });

  it('enxerga o que é da sua cidade (em qualquer estado) e o público; nunca outra cidade', async () => {
    await as(mod(), async (tx) => {
      expect(await col(tx, BUSINESSES)).toEqual([
        'farmacia-modelo-a2',
        'mercado-modelo-n1',
        'padaria-modelo-a1',
      ]);
      // N2 (importado, vizinha) e T1 (cidade de teste) ficam fora do escopo
      expect(await col(tx, `SELECT slug FROM mc.cities`)).toEqual([
        'itamaraju',
        'teixeira-de-freitas',
      ]);
    });
  });

  it('vê contatos privados somente da sua cidade', async () => {
    await as(mod(), async (tx) => {
      expect(await col(tx, 'SELECT value FROM mc.business_contacts')).toEqual([
        '7300000001',
        '7300000002',
      ]);
    });
  });

  it('altera empresa e status na sua cidade, mas não em outra (0 linhas afetadas)', async () => {
    await as(mod(), async (tx) => {
      const own = await tx.query(
        `UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1 RETURNING id`,
        [w.biz.A1],
      );
      expect(own.rows).toHaveLength(1);
      const other = await tx.query(
        `UPDATE mc.businesses SET name = 'Invadido' WHERE id = $1 RETURNING id`,
        [w.biz.N2],
      );
      expect(other.rows).toHaveLength(0);
      const test = await tx.query(
        `UPDATE mc.businesses SET name = 'Invadido' WHERE id = $1 RETURNING id`,
        [w.biz.T1],
      );
      expect(test.rows).toHaveLength(0);
    });
  });

  it('não cria empresa em outra cidade', async () => {
    await expect(
      as(mod(), (tx) =>
        tx.query(
          `INSERT INTO mc.businesses (city_id, name, slug, source) VALUES ($1, 'Fora', 'fora', 'manual')`,
          [w.cities.neighbor],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    const ok = await as(mod(), (tx) =>
      tx.query(
        `INSERT INTO mc.businesses (city_id, name, slug, source) VALUES ($1, 'Dentro', 'dentro', 'manual') RETURNING id`,
        [w.cities.tdf],
      ),
    );
    expect(ok.rows).toHaveLength(1);
  });

  it('não lê auditoria, usuários de terceiros nem vínculos alheios; não gerencia papéis', async () => {
    await as(mod(), async (tx) => {
      expect((await tx.query('SELECT 1 FROM mc.audit_logs')).rows).toHaveLength(0);
      expect(await col(tx, 'SELECT email FROM mc.users')).toEqual(['mod-tdf@exemplo.invalid']);
      expect(
        (await tx.query('SELECT 1 FROM mc.memberships WHERE user_id <> $1', [w.users.modTdf])).rows,
      ).toHaveLength(0);
    });
    await expect(
      as(mod(), (tx) =>
        tx.query(
          `INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`,
          [w.users.consumer, w.cities.tdf],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('registra supressão (qualquer cidade onde modera) e enxerga a lista', async () => {
    await as(mod(), async (tx) => {
      await tx.query(
        `INSERT INTO mc.suppressions (business_id, reason_code, decided_by) VALUES ($1, 'residencial', $2)`,
        [w.biz.A1, w.users.modTdf],
      );
      expect((await tx.query('SELECT 1 FROM mc.suppressions')).rows).toHaveLength(1);
    });
  });

  it('moderador SUSPENSO perde todos os poderes', async () => {
    await as({ userId: w.users.suspendedMod }, async (tx) => {
      expect(await col(tx, BUSINESSES)).toEqual(['mercado-modelo-n1']);
    });
  });
});

describe('moderador da cidade vizinha', () => {
  it('vê o que é da sua cidade e não vê Teixeira de Freitas', async () => {
    await as({ userId: w.users.modNeighbor }, async (tx) => {
      expect(await col(tx, BUSINESSES)).toEqual(['mercado-modelo-n1', 'oficina-modelo-n2']);
    });
  });
});

describe('operador regional (território exclusivo)', () => {
  it('opera só a cidade atribuída', async () => {
    await as({ userId: w.users.regionalTdf }, async (tx) => {
      expect(await col(tx, BUSINESSES)).toEqual([
        'farmacia-modelo-a2',
        'mercado-modelo-n1',
        'padaria-modelo-a1',
      ]);
      const outside = await tx.query(
        `UPDATE mc.businesses SET name = 'X' WHERE id = $1 RETURNING id`,
        [w.biz.N2],
      );
      expect(outside.rows).toHaveLength(0);
    });
  });
});

describe('proprietário', () => {
  it('vê e edita só a própria empresa; a do vizinho de cidade/negócio não', async () => {
    await as({ userId: w.users.ownerA1 }, async (tx) => {
      expect(await col(tx, BUSINESSES)).toEqual(['mercado-modelo-n1', 'padaria-modelo-a1']);
      const own = await tx.query(
        `UPDATE mc.businesses SET description = 'Pães quentes' WHERE id = $1 RETURNING id`,
        [w.biz.A1],
      );
      expect(own.rows).toHaveLength(1);
      const other = await tx.query(
        `UPDATE mc.businesses SET description = 'x' WHERE id = $1 RETURNING id`,
        [w.biz.A2],
      );
      expect(other.rows).toHaveLength(0);
    });
  });

  it('não muda status, reivindicação, CNPJ, cidade nem origem (mudança sensível = moderação)', async () => {
    for (const set of [
      `status = 'publicado'`,
      `claim_status = 'verificado'`,
      `cnpj = 'AAAAAAAAAAAA00'`,
      `source = 'comerciante'`,
      `slug = 'url-trocada'`,
      `city_id = '${w.cities.neighbor}'`,
    ]) {
      await expect(
        as({ userId: w.users.ownerA1 }, (tx) =>
          tx.query(`UPDATE mc.businesses SET ${set} WHERE id = $1`, [w.biz.A1]),
        ),
        set,
      ).rejects.toThrow(/restrito à moderação|violates|row-level/);
    }
  });

  it('edita contato da própria empresa e torna-o público; não mexe no de outra', async () => {
    await as({ userId: w.users.ownerA1 }, async (tx) => {
      const own = await tx.query(
        `UPDATE mc.business_contacts SET visibility = 'publica' WHERE business_id = $1 RETURNING id`,
        [w.biz.A1],
      );
      expect(own.rows).toHaveLength(1);
    });
    await as({ userId: w.users.ownerA1 }, async (tx) => {
      const other = await tx.query(
        `UPDATE mc.business_contacts SET visibility = 'publica' WHERE business_id = $1 RETURNING id`,
        [w.biz.N1],
      );
      expect(other.rows).toHaveLength(0);
    });
  });

  it('não cria empresa nova nesta fase (cadastro entra por moderação/importação)', async () => {
    await expect(
      as({ userId: w.users.ownerA1 }, (tx) =>
        tx.query(
          `INSERT INTO mc.businesses (city_id, name, slug, source) VALUES ($1, 'Nova', 'nova', 'comerciante')`,
          [w.cities.tdf],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe('colaborador, financeiro e agente', () => {
  it('colaborador com permissão só de métricas não lê nem edita o perfil', async () => {
    await as({ userId: w.users.collabA1 }, async (tx) => {
      expect(await col(tx, BUSINESSES)).toEqual(['mercado-modelo-n1']); // só o público
      const upd = await tx.query(
        `UPDATE mc.businesses SET description = 'x' WHERE id = $1 RETURNING id`,
        [w.biz.A1],
      );
      expect(upd.rows).toHaveLength(0);
    });
  });

  it('financeiro não vê dados privados do diretório (e com MFA também não)', async () => {
    for (const mfa of [false, true]) {
      await as({ userId: w.users.finance, mfa }, async (tx) => {
        expect(await col(tx, BUSINESSES)).toEqual(['mercado-modelo-n1']);
        expect(
          (await tx.query('SELECT 1 FROM mc.business_contacts WHERE visibility = $1', ['privada']))
            .rows,
        ).toHaveLength(0);
      });
    }
  });

  it('agente de importação não lê cadastro privado nem modera', async () => {
    await as({ userId: w.users.agent }, async (tx) => {
      expect(await col(tx, BUSINESSES)).toEqual(['mercado-modelo-n1']);
      const upd = await tx.query(
        `UPDATE mc.businesses SET status = 'arquivado' WHERE id = $1 RETURNING id`,
        [w.biz.A1],
      );
      expect(upd.rows).toHaveLength(0);
    });
  });

  it('usuário sem vínculo (consumidor) não passa do público', async () => {
    await as({ userId: w.users.consumer }, async (tx) => {
      expect(await col(tx, BUSINESSES)).toEqual(['mercado-modelo-n1']);
      expect(await col(tx, 'SELECT email FROM mc.users')).toEqual(['consumer@exemplo.invalid']);
    });
  });
});

describe('administrador (exige MFA)', () => {
  it('sem MFA não tem nenhum poder', async () => {
    await as({ userId: w.users.admin, mfa: false }, async (tx) => {
      expect(await col(tx, BUSINESSES)).toEqual(['mercado-modelo-n1']);
      expect((await tx.query('SELECT 1 FROM mc.audit_logs')).rows).toHaveLength(0);
    });
    await expect(
      as({ userId: w.users.admin, mfa: false }, (tx) =>
        tx.query(`UPDATE mc.cities SET name = 'X' WHERE id = $1`, [w.cities.tdf]),
      ),
    ).resolves.toMatchObject({ rows: [] });
    const name = await t.db.query<{ name: string }>('SELECT name FROM mc.cities WHERE id = $1', [
      w.cities.tdf,
    ]);
    expect(name.rows[0]!.name).toBe('Teixeira de Freitas');
  });

  it('com MFA gerencia cidades, papéis e lê a auditoria de qualquer cidade', async () => {
    await as({ userId: w.users.admin, mfa: true }, async (tx) => {
      expect(await col(tx, 'SELECT slug FROM mc.cities')).toEqual([
        'cidade-teste',
        'itamaraju',
        'teixeira-de-freitas',
      ]);
      const upd = await tx.query(
        `UPDATE mc.cities SET name = 'Teixeira de Freitas' WHERE id = $1 RETURNING id`,
        [w.cities.tdf],
      );
      expect(upd.rows).toHaveLength(1);
      expect((await tx.query('SELECT 1 FROM mc.audit_logs')).rows.length).toBeGreaterThan(0);
      const grant = await tx.query(
        `INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2) RETURNING id`,
        [w.users.consumer, w.cities.tdf],
      );
      expect(grant.rows).toHaveLength(1);
    });
  });

  it('mesmo administrador não publica perfil em cidade em preparação (guarda do banco)', async () => {
    await expect(
      as({ userId: w.users.admin, mfa: true }, (tx) =>
        tx
          .query(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [w.biz.A1])
          .then(() =>
            tx.query(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [w.biz.A1]),
          ),
      ),
    ).rejects.toThrow(/não é pública/);
  });
});

describe('worker de importação (mc_worker)', () => {
  const worker: Session = { role: 'mc_worker' };

  it('cria cadastro só como importado/em_revisão, jamais publicado', async () => {
    await as(worker, async (tx) => {
      const ok = await tx.query(
        `INSERT INTO mc.businesses (city_id, name, slug, source, status) VALUES ($1, 'Importada', 'importada', 'receita_federal', 'importado') RETURNING id`,
        [w.cities.tdf],
      );
      expect(ok.rows).toHaveLength(1);
    });
    // Inserir já "publicado" é barrado em duas camadas: gatilho de publicação e RLS (o gatilho dispara primeiro).
    await expect(
      as(worker, (tx) =>
        tx.query(
          `INSERT INTO mc.businesses (city_id, name, slug, source, status) VALUES ($1, 'Pub', 'pub', 'receita_federal', 'publicado')`,
          [w.cities.neighbor],
        ),
      ),
    ).rejects.toThrow(/row-level security|sem categoria/);
  });

  it('não altera cadastro já publicado', async () => {
    await as(worker, async (tx) => {
      const upd = await tx.query(`UPDATE mc.businesses SET name = 'X' WHERE id = $1 RETURNING id`, [
        w.biz.N1,
      ]);
      expect(upd.rows).toHaveLength(0);
    });
  });

  it('só o RLS impede o worker de publicar: com todos os gatilhos satisfeitos, a política recusa', async () => {
    // Cenário em que a transição é válida, a cidade é pública e há categoria: nenhum gatilho barra.
    // Prepara como dono e troca para o papel do worker NA MESMA transação (que sempre desfaz).
    await expect(
      runInSession(t.db, { role: null }, async (tx) => {
        await tx.query(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [w.biz.N2]);
        await tx.exec('SET LOCAL ROLE mc_worker');
        await tx.query(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [w.biz.N2]);
      }),
    ).rejects.toThrow(/new row violates row-level security policy/);
  });

  it('o MESMO caso, feito por um moderador da cidade, é permitido (prova de que o cenário é válido)', async () => {
    const published = await runInSession(t.db, { role: null }, async (tx) => {
      await tx.query(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [w.biz.N2]);
      await tx.exec('SET LOCAL ROLE mc_app');
      await tx.query(`SELECT set_config('mc.user_id', $1, true)`, [w.users.modNeighbor]);
      const r = await tx.query(
        `UPDATE mc.businesses SET status = 'publicado' WHERE id = $1 RETURNING status`,
        [w.biz.N2],
      );
      return r.rows;
    });
    expect(published).toEqual([{ status: 'publicado' }]);
  });

  it('só grava contato PRIVADO (contato cadastral exige confirmação do comerciante)', async () => {
    await expect(
      as(worker, (tx) =>
        tx.query(
          `INSERT INTO mc.business_contacts (business_id, city_id, channel, value, visibility, source) VALUES ($1, $2, 'telefone', '7399990000', 'publica', 'receita_federal')`,
          [w.biz.A1, w.cities.tdf],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await as(worker, async (tx) => {
      const ok = await tx.query(
        `INSERT INTO mc.business_contacts (business_id, city_id, channel, value, visibility, source) VALUES ($1, $2, 'telefone', '7399990000', 'privada', 'receita_federal') RETURNING id`,
        [w.biz.A1, w.cities.tdf],
      );
      expect(ok.rows).toHaveLength(1);
    });
  });

  it('lê e grava registros de origem; usuários e vínculos continuam fora do alcance', async () => {
    await as(worker, async (tx) => {
      await tx.query(
        `INSERT INTO mc.source_records (source, external_id, version, content_hash, license, collected_at)
         VALUES ('sintetico', '1', '2026-11', repeat('a', 64), 'teste', now())`,
      );
      expect((await tx.query('SELECT 1 FROM mc.source_records')).rows).toHaveLength(1);
    });
    await expect(as(worker, (tx) => tx.query('SELECT 1 FROM mc.users'))).rejects.toThrow(
      /permission denied/,
    );
    await expect(as(worker, (tx) => tx.query('SELECT 1 FROM mc.memberships'))).rejects.toThrow(
      /permission denied/,
    );
  });
});

describe('sessão: entradas são validadas antes de virar SQL/contexto', () => {
  it('recusa papel fora da lista e userId que não é UUID (sem tocar no banco)', async () => {
    await expect(runInSession(t.db, { role: 'postgres' as never }, async () => 1)).rejects.toThrow(
      /papel de runtime inválido/,
    );
    await expect(
      runInSession(t.db, { role: 'mc_app; DROP SCHEMA mc CASCADE' as never }, async () => 1),
    ).rejects.toThrow(/papel de runtime inválido/);
    await expect(
      runInSession(t.db, { userId: "x'); DROP TABLE mc.users; --" }, async () => 1),
    ).rejects.toThrow(/userId inválido/);
    // o esquema continua intacto
    expect((await t.db.query('SELECT 1 FROM mc.users LIMIT 1')).rows).toHaveLength(1);
  });
});

describe('o banco nunca confia em papel informado pelo cliente', () => {
  it('definir mc.user_id de um admin SEM vínculo/MFA não concede nada; só o vínculo real vale', async () => {
    await as({ userId: w.users.consumer, mfa: true }, async (tx) => {
      expect((await tx.query('SELECT 1 FROM mc.audit_logs')).rows).toHaveLength(0);
      const grant = await tx.query(
        `SELECT mc.is_admin() AS admin, mc.can('business.moderate', $1) AS mod`,
        [w.cities.tdf],
      );
      expect(grant.rows[0]).toEqual({ admin: false, mod: false });
    });
  });

  it('mc_app não escreve em audit_logs, nem altera/apaga o que existe', async () => {
    await as({ userId: w.users.admin, mfa: true }, async (tx) => {
      await expect(
        tx.query(`INSERT INTO mc.audit_logs (action, object_type) VALUES ('x', 'y')`),
      ).rejects.toThrow(/permission denied/);
    });
    await as({ userId: w.users.admin, mfa: true }, async (tx) => {
      await expect(tx.query(`UPDATE mc.audit_logs SET action = 'x'`)).rejects.toThrow(
        /permission denied/,
      );
    });
    await as({ userId: w.users.admin, mfa: true }, async (tx) => {
      await expect(tx.query(`DELETE FROM mc.audit_logs`)).rejects.toThrow(/permission denied/);
    });
  });
});
