import {
  BUSINESS_STATUSES,
  CLAIM_STATUSES,
  PERMISSIONS,
  ROLES,
  canTransitionBusiness,
  canTransitionClaim,
  membershipProblems,
  type Membership,
  type Permission,
  type Role,
} from '@mc360/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInSession, type SqlExecutor } from '../src';
import { createTestDb, type TestDb } from '../src/testing';
import { buildWorld, inRollback, syntheticCnpj, type World } from './fixtures';

let t: TestDb;
let w: World;
let counter = 1000;

beforeAll(async () => {
  t = await createTestDb();
  w = await buildWorld(t.db);
}, 180_000);
afterAll(async () => t.close());

async function newBusiness(tx: SqlExecutor, cityId: string, status = 'importado'): Promise<string> {
  counter += 1;
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO mc.businesses (city_id, cnpj, name, slug, status, source)
     VALUES ($1, $2, $3, $4, $5::mc.business_status, 'sintetico') RETURNING id`,
    [
      cityId,
      syntheticCnpj(counter),
      `Empresa Teste ${counter}`,
      `empresa-teste-${counter}`,
      status,
    ],
  );
  return rows[0]!.id;
}

async function addCategory(tx: SqlExecutor, businessId: string, cityId: string): Promise<void> {
  await tx.query(
    'INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary) VALUES ($1, $2, $3, true)',
    [businessId, cityId, w.categories.alimentacao],
  );
}

describe('cidades', () => {
  it('rejeita código IBGE fora do formato', async () => {
    await expect(
      inRollback(t.db, (tx) =>
        tx.query(
          `INSERT INTO mc.cities (ibge_code, uf, slug, name) VALUES ('abc', 'BA', 'x', 'X')`,
        ),
      ),
    ).rejects.toThrow(/check constraint/i);
  });

  it('UF + slug são únicos', async () => {
    await expect(
      inRollback(t.db, (tx) =>
        tx.query(
          `INSERT INTO mc.cities (ibge_code, uf, slug, name) VALUES ('2900001', 'BA', 'itamaraju', 'Outra')`,
        ),
      ),
    ).rejects.toThrow(/unique|duplicate/i);
  });

  it('código com prefixo 99 só existe para cidade de teste, e vice-versa', async () => {
    await expect(
      inRollback(t.db, (tx) =>
        tx.query(
          `INSERT INTO mc.cities (ibge_code, uf, slug, name) VALUES ('9999998', 'BA', 'falsa', 'Falsa')`,
        ),
      ),
    ).rejects.toThrow(/cities_test_consistency/);
    await expect(
      inRollback(t.db, (tx) =>
        tx.query(
          `INSERT INTO mc.cities (ibge_code, uf, slug, name, is_test, status) VALUES ('2900002', 'BA', 'f2', 'F2', true, 'teste')`,
        ),
      ),
    ).rejects.toThrow(/cities_test_consistency/);
  });
});

describe('guarda de publicação (o banco recusa o que a política proíbe)', () => {
  it('Teixeira de Freitas (em preparação) não publica nenhum perfil', async () => {
    await expect(
      inRollback(t.db, (tx) =>
        tx.query(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [w.biz.A2]),
      ),
    ).rejects.toThrow(/não é pública/);
  });

  it('cidade de teste nunca publica, nem passando pela revisão', async () => {
    await expect(
      inRollback(t.db, async (tx) => {
        await tx.query(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [w.biz.T1]);
        await tx.query(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [w.biz.T1]);
      }),
    ).rejects.toThrow(/não é pública/);
  });

  it('perfil sem categoria não publica', async () => {
    await expect(
      inRollback(t.db, async (tx) => {
        const id = await newBusiness(tx, w.cities.neighbor, 'em_revisao');
        await tx.query(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [id]);
      }),
    ).rejects.toThrow(/sem categoria/);
  });

  it('perfil completo em cidade pública publica e ganha published_at', async () => {
    const publishedAt = await inRollback(t.db, async (tx) => {
      const id = await newBusiness(tx, w.cities.neighbor, 'em_revisao');
      await addCategory(tx, id, w.cities.neighbor);
      await tx.query(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [id]);
      return (
        await tx.query<{ published_at: string | null }>(
          'SELECT published_at FROM mc.businesses WHERE id = $1',
          [id],
        )
      ).rows[0]!.published_at;
    });
    expect(publishedAt).not.toBeNull();
  });

  it('registro suprimido (por CNPJ ou por id) nunca é republicado', async () => {
    await expect(
      inRollback(t.db, async (tx) => {
        const id = await newBusiness(tx, w.cities.neighbor, 'em_revisao');
        await addCategory(tx, id, w.cities.neighbor);
        const { rows } = await tx.query<{ cnpj: string }>(
          'SELECT cnpj FROM mc.businesses WHERE id = $1',
          [id],
        );
        await tx.query(
          `INSERT INTO mc.suppressions (cnpj, reason_code) VALUES ($1, 'solicitacao_titular')`,
          [rows[0]!.cnpj],
        );
        await tx.query(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [id]);
      }),
    ).rejects.toThrow(/suprimido/);
    await expect(
      inRollback(t.db, async (tx) => {
        const id = await newBusiness(tx, w.cities.neighbor, 'em_revisao');
        await addCategory(tx, id, w.cities.neighbor);
        await tx.query(
          `INSERT INTO mc.suppressions (business_id, reason_code) VALUES ($1, 'duplicidade')`,
          [id],
        );
        await tx.query(`UPDATE mc.businesses SET status = 'publicado' WHERE id = $1`, [id]);
      }),
    ).rejects.toThrow(/suprimido/);
  });
});

describe('transições de estado: o banco concorda com o domínio em TODOS os pares', () => {
  const statusPath: Record<string, string[]> = {
    importado: [],
    em_revisao: ['em_revisao'],
    publicado: ['em_revisao', 'publicado'],
    suspenso: ['em_revisao', 'publicado', 'suspenso'],
    arquivado: ['arquivado'],
  };
  const claimPath: Record<string, string[]> = {
    nao_reivindicado: [],
    reivindicacao_pendente: ['reivindicacao_pendente'],
    reivindicado: ['reivindicacao_pendente', 'reivindicado'],
    verificado: ['reivindicacao_pendente', 'verificado'],
    rejeitado: ['reivindicacao_pendente', 'rejeitado'],
  };

  async function attempt(
    column: 'status' | 'claim_status',
    path: string[],
    target: string,
  ): Promise<boolean> {
    return inRollback(t.db, async (tx) => {
      const id = await newBusiness(tx, w.cities.neighbor);
      await addCategory(tx, id, w.cities.neighbor);
      const type = column === 'status' ? 'mc.business_status' : 'mc.claim_status';
      for (const step of path) {
        await tx.query(`UPDATE mc.businesses SET ${column} = $2::${type} WHERE id = $1`, [
          id,
          step,
        ]);
      }
      try {
        await tx.query(`UPDATE mc.businesses SET ${column} = $2::${type} WHERE id = $1`, [
          id,
          target,
        ]);
        return true;
      } catch {
        return false;
      }
    });
  }

  it('status do cadastro (25 pares)', async () => {
    const mismatches: string[] = [];
    for (const from of BUSINESS_STATUSES) {
      for (const to of BUSINESS_STATUSES) {
        if (from === to) continue;
        const sql = await attempt('status', statusPath[from]!, to);
        if (sql !== canTransitionBusiness(from, to)) mismatches.push(`${from}→${to}: banco=${sql}`);
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('status de reivindicação (25 pares)', async () => {
    const mismatches: string[] = [];
    for (const from of CLAIM_STATUSES) {
      for (const to of CLAIM_STATUSES) {
        if (from === to) continue;
        const sql = await attempt('claim_status', claimPath[from]!, to);
        if (sql !== canTransitionClaim(from, to)) mismatches.push(`${from}→${to}: banco=${sql}`);
      }
    }
    expect(mismatches).toEqual([]);
  });
});

describe('localização', () => {
  const insertLocation = (
    tx: SqlExecutor,
    businessId: string,
    cityId: string,
    lon: number,
    lat: number,
  ) =>
    tx.query(
      `INSERT INTO mc.business_locations (business_id, city_id, geog, precision, source)
       VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography, 'exata', 'sintetico')`,
      [businessId, cityId, lon, lat],
    );

  it('aceita coordenada dentro de Teixeira de Freitas e recusa a de outro município', async () => {
    await inRollback(t.db, async (tx) => {
      const ok = await newBusiness(tx, w.cities.tdf);
      await insertLocation(tx, ok, w.cities.tdf, -39.742, -17.535);
    });
    await expect(
      inRollback(t.db, async (tx) => {
        const id = await newBusiness(tx, w.cities.tdf);
        await insertLocation(tx, id, w.cities.tdf, -39.268, -16.449); // Itabuna
      }),
    ).rejects.toThrow(/fora do limite do município/);
  });

  it('mover a coordenada para fora do município também é recusado', async () => {
    await expect(
      inRollback(t.db, async (tx) => {
        const id = await newBusiness(tx, w.cities.tdf);
        await insertLocation(tx, id, w.cities.tdf, -39.742, -17.535);
        await tx.query(
          `UPDATE mc.business_locations SET geog = ST_SetSRID(ST_MakePoint(-38.5, -12.97), 4326)::geography WHERE business_id = $1`,
          [id],
        );
      }),
    ).rejects.toThrow(/fora do limite do município/);
  });

  it('coordenada e precisão são coerentes (sem coordenada = precisão desconhecida)', async () => {
    await inRollback(t.db, async (tx) => {
      const id = await newBusiness(tx, w.cities.tdf);
      await tx.query(
        `INSERT INTO mc.business_locations (business_id, city_id, precision, source) VALUES ($1, $2, 'desconhecida', 'sintetico')`,
        [id, w.cities.tdf],
      );
    });
    await expect(
      inRollback(t.db, async (tx) => {
        const id = await newBusiness(tx, w.cities.tdf);
        await tx.query(
          `INSERT INTO mc.business_locations (business_id, city_id, precision, source) VALUES ($1, $2, 'exata', 'sintetico')`,
          [id, w.cities.tdf],
        );
      }),
    ).rejects.toThrow(/business_locations_geog_precision/);
  });

  it('filho de empresa só pode apontar para a MESMA cidade da empresa (FK composta)', async () => {
    await expect(
      inRollback(t.db, (tx) =>
        tx.query(
          `INSERT INTO mc.business_contacts (business_id, city_id, channel, value, source)
           VALUES ($1, $2, 'telefone', '7300000009', 'sintetico')`,
          [w.biz.A1, w.cities.neighbor],
        ),
      ),
    ).rejects.toThrow(/foreign key/i);
  });

  it('por padrão, localização e contato nascem PRIVADOS', async () => {
    await inRollback(t.db, async (tx) => {
      const id = await newBusiness(tx, w.cities.tdf);
      await tx.query(
        `INSERT INTO mc.business_locations (business_id, city_id, precision, source) VALUES ($1, $2, 'desconhecida', 's')`,
        [id, w.cities.tdf],
      );
      await tx.query(
        `INSERT INTO mc.business_contacts (business_id, city_id, channel, value, source) VALUES ($1, $2, 'email', 'a@exemplo.invalid', 's')`,
        [id, w.cities.tdf],
      );
      const { rows } = await tx.query<{ v: string }>(
        `SELECT visibility::text AS v FROM mc.business_locations WHERE business_id = $1
         UNION ALL SELECT visibility::text FROM mc.business_contacts WHERE business_id = $1`,
        [id],
      );
      expect(rows.map((r) => r.v)).toEqual(['privada', 'privada']);
    });
  });
});

describe('empresas', () => {
  it('CNPJ: formato, unicidade (filial é outra empresa) e slug único por cidade', async () => {
    await expect(
      inRollback(t.db, (tx) =>
        tx.query(
          `INSERT INTO mc.businesses (city_id, cnpj, name, slug, source) VALUES ($1, '123', 'Abc', 'abc', 'manual')`,
          [w.cities.tdf],
        ),
      ),
    ).rejects.toThrow(/check constraint/i);
    const cnpj = syntheticCnpj(1001);
    await expect(
      inRollback(t.db, async (tx) => {
        await tx.query(
          `INSERT INTO mc.businesses (city_id, cnpj, name, slug, source) VALUES ($1, $2, 'Matriz', 'matriz', 'manual')`,
          [w.cities.tdf, cnpj],
        );
        await tx.query(
          `INSERT INTO mc.businesses (city_id, cnpj, name, slug, source) VALUES ($1, $2, 'Outra', 'outra', 'manual')`,
          [w.cities.tdf, cnpj],
        );
      }),
    ).rejects.toThrow(/businesses_cnpj_key|duplicate/i);
    // mesmo slug em cidades diferentes é permitido; na mesma cidade, não
    await inRollback(t.db, async (tx) => {
      await tx.query(
        `INSERT INTO mc.businesses (city_id, name, slug, source) VALUES ($1, 'Loja', 'loja-x', 'manual'), ($2, 'Loja', 'loja-x', 'manual')`,
        [w.cities.tdf, w.cities.neighbor],
      );
    });
    await expect(
      inRollback(t.db, (tx) =>
        tx.query(
          `INSERT INTO mc.businesses (city_id, name, slug, source) VALUES ($1, 'Loja', 'loja-y', 'manual'), ($1, 'Loja 2', 'loja-y', 'manual')`,
          [w.cities.tdf],
        ),
      ),
    ).rejects.toThrow(/unique|duplicate/i);
  });

  it('uma única categoria principal por empresa', async () => {
    await expect(
      inRollback(t.db, (tx) =>
        tx.query(
          `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary) VALUES ($1, $2, $3, true)`,
          [w.biz.A1, w.cities.tdf, w.categories.farmacias],
        ),
      ),
    ).rejects.toThrow(/one_primary|unique|duplicate/i);
  });

  it('horário inválido é recusado', async () => {
    await expect(
      inRollback(t.db, (tx) =>
        tx.query(
          `INSERT INTO mc.business_hours (business_id, city_id, weekday, opens, closes, source) VALUES ($1, $2, 9, '08:00', '18:00', 's')`,
          [w.biz.A1, w.cities.tdf],
        ),
      ),
    ).rejects.toThrow(/check constraint/i);
    await expect(
      inRollback(t.db, (tx) =>
        tx.query(
          `INSERT INTO mc.business_hours (business_id, city_id, weekday, opens, closes, source) VALUES ($1, $2, 1, '08:00', '08:00', 's')`,
          [w.biz.A1, w.cities.tdf],
        ),
      ),
    ).rejects.toThrow(/check constraint/i);
  });
});

describe('vínculos: o banco aceita exatamente o que o domínio considera consistente', () => {
  const permissionSets: readonly (readonly Permission[])[] = [
    [],
    ['metrics.read_own'],
    ['business.edit_profile', 'business.read_private'],
    ['import.run'],
    ['business.read_private'],
    ['billing.manage'],
    ['role.manage'],
  ];

  it('matriz papel × cidade × empresa × permissões', async () => {
    const mismatches: string[] = [];
    let checked = 0;
    for (const role of ROLES) {
      for (const cityId of [null, w.cities.tdf]) {
        for (const businessId of [null, w.biz.A1]) {
          // A1 pertence a Teixeira de Freitas: combinação com outra cidade seria erro de FK, não de papel.
          if (businessId !== null && cityId === w.cities.neighbor) continue;
          for (const permissions of permissionSets) {
            const membership: Membership = {
              role: role as Role,
              cityId,
              businessId,
              permissions,
              status: 'ativo',
            };
            const domainOk = membershipProblems(membership).length === 0;
            const kind = role === 'agente' ? 'servico' : 'humano';
            const dbOk = await inRollback(t.db, async (tx) => {
              const { rows } = await tx.query<{ id: string }>(
                `INSERT INTO mc.users (email, kind) VALUES ($1, $2::mc.user_kind) RETURNING id`,
                [`vinculo-${checked}@exemplo.invalid`, kind],
              );
              try {
                await tx.query(
                  `INSERT INTO mc.memberships (user_id, role, city_id, business_id, permissions)
                   VALUES ($1, $2::mc.membership_role, $3, $4, $5::text[])`,
                  [rows[0]!.id, role, cityId, businessId, permissions],
                );
                return true;
              } catch {
                return false;
              }
            });
            checked += 1;
            if (domainOk !== dbOk) {
              mismatches.push(
                `${role} city=${cityId ? 'sim' : 'nulo'} biz=${businessId ? 'sim' : 'nulo'} perms=[${permissions}] domínio=${domainOk} banco=${dbOk}`,
              );
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(80);
    expect(mismatches).toEqual([]);
  });

  it('a lista de permissões do banco aceita exatamente as do domínio', async () => {
    for (const permission of PERMISSIONS) {
      await inRollback(t.db, async (tx) => {
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO mc.users (email, kind) VALUES ('p@exemplo.invalid', 'servico') RETURNING id`,
        );
        // 'agente' aceita só import.run/read_private (teto), mas a CHECK "known" só é violada por nome desconhecido
        const attempt = tx.query(
          `INSERT INTO mc.memberships (user_id, role, permissions) VALUES ($1, 'agente', $2::text[])`,
          [rows[0]!.id, [permission]],
        );
        const ceilingOk = permission === 'import.run' || permission === 'business.read_private';
        if (ceilingOk) await attempt;
        else await expect(attempt).rejects.toThrow(/agente_ceiling/);
      });
    }
    await expect(
      inRollback(t.db, async (tx) => {
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO mc.users (email, kind) VALUES ('q@exemplo.invalid', 'servico') RETURNING id`,
        );
        await tx.query(
          `INSERT INTO mc.memberships (user_id, role, permissions) VALUES ($1, 'agente', ARRAY['inventada'])`,
          [rows[0]!.id],
        );
      }),
    ).rejects.toThrow(/violates check constraint/); // recusada (o teto do agente ou a lista de conhecidas)
  });

  it('identidade de serviço só serve ao papel agente (e agente só usa identidade de serviço)', async () => {
    await expect(
      inRollback(t.db, (tx) =>
        tx.query(
          `INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`,
          [w.users.agent, w.cities.tdf],
        ),
      ),
    ).rejects.toThrow(/identidade de serviço só pode/);
    await expect(
      inRollback(t.db, (tx) =>
        tx.query(
          `INSERT INTO mc.memberships (user_id, role, permissions) VALUES ($1, 'agente', ARRAY['import.run'])`,
          [w.users.consumer],
        ),
      ),
    ).rejects.toThrow(/exige identidade de serviço/);
  });

  it('vínculo empresarial com cidade diferente da empresa é recusado (FK composta)', async () => {
    await expect(
      inRollback(t.db, (tx) =>
        tx.query(
          `INSERT INTO mc.memberships (user_id, role, city_id, business_id) VALUES ($1, 'proprietario', $2, $3)`,
          [w.users.consumer, w.cities.neighbor, w.biz.A1],
        ),
      ),
    ).rejects.toThrow(/foreign key/i);
  });
});

describe('auditoria', () => {
  it('mudanças sensíveis geram trilha só com as colunas autorizadas (sem PII)', async () => {
    const rows = await inRollback(t.db, async (tx) => {
      await tx.query(`UPDATE mc.businesses SET status = 'em_revisao' WHERE id = $1`, [w.biz.A1]);
      const { rows: out } = await tx.query<{
        object_type: string;
        action: string;
        metadata: Record<string, unknown>;
      }>(
        `SELECT object_type, action, metadata FROM mc.audit_logs WHERE object_id = $1 ORDER BY id DESC LIMIT 1`,
        [w.biz.A1],
      );
      return out;
    });
    expect(rows[0]).toMatchObject({ object_type: 'businesses', action: 'update' });
    expect(rows[0]!.metadata).toEqual({ status: { old: 'importado', new: 'em_revisao' } });
  });

  it('não registra o e-mail do usuário', async () => {
    const meta = await inRollback(t.db, async (tx) => {
      await tx.query(`INSERT INTO mc.users (email) VALUES ('segredo@exemplo.invalid')`);
      const { rows } = await tx.query<{ metadata: unknown }>(
        `SELECT metadata FROM mc.audit_logs WHERE object_type = 'users' ORDER BY id DESC LIMIT 1`,
      );
      return JSON.stringify(rows[0]?.metadata);
    });
    expect(meta).not.toContain('segredo');
  });

  it('alteração que não toca coluna auditada não gera linha', async () => {
    const delta = await inRollback(t.db, async (tx) => {
      const before = (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM mc.audit_logs'))
        .rows[0]!.n;
      await tx.query(`UPDATE mc.businesses SET description = 'texto novo' WHERE id = $1`, [
        w.biz.A1,
      ]);
      return (
        (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM mc.audit_logs')).rows[0]!.n -
        before
      );
    });
    expect(delta).toBe(0);
  });

  it('registra quem agiu (usuário da sessão)', async () => {
    const actor = await runInSession(t.db, { userId: w.users.admin, mfa: true }, async (tx) => {
      await tx.query(`UPDATE mc.memberships SET status = 'revogado' WHERE user_id = $1`, [
        w.users.ownerA2,
      ]);
      return (
        await tx.query<{ actor_id: string; actor_kind: string }>(
          `SELECT actor_id, actor_kind FROM mc.audit_logs WHERE object_type = 'memberships' ORDER BY id DESC LIMIT 1`,
        )
      ).rows[0];
    });
    expect(actor).toEqual({ actor_id: w.users.admin, actor_kind: 'usuario' });
  });

  it('a trilha é append-only: nem o dono altera, apaga ou trunca', async () => {
    await expect(
      inRollback(t.db, (tx) => tx.query(`UPDATE mc.audit_logs SET action = 'x'`)),
    ).rejects.toThrow(/append-only/);
    await expect(inRollback(t.db, (tx) => tx.query(`DELETE FROM mc.audit_logs`))).rejects.toThrow(
      /append-only/,
    );
    await expect(inRollback(t.db, (tx) => tx.query(`TRUNCATE mc.audit_logs`))).rejects.toThrow(
      /append-only/,
    );
  });
});
