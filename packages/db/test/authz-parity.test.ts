/**
 * PARIDADE: a regra de autorização existe em dois lugares (TypeScript, na API; SQL, no banco).
 * Este teste exige que as duas decidam IGUAL em toda a matriz papel × escopo × permissão × recurso × MFA.
 * Se alguém mudar uma e esquecer a outra, o teste quebra.
 */
import {
  ANONYMOUS_PERMISSIONS,
  AUTHENTICATED_PERMISSIONS,
  PERMISSIONS,
  ROLES,
  ROLE_PERMISSIONS,
  can,
  type Actor,
  type Membership,
  type MembershipStatus,
  type Permission,
  type Role,
} from '@mc360/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInSession } from '../src';
import { createTestDb, type TestDb } from '../src/testing';
import { buildWorld, type World } from './fixtures';

let t: TestDb;
let w: World;

beforeAll(async () => {
  t = await createTestDb();
  w = await buildWorld(t.db);
}, 180_000);
afterAll(async () => t.close());

describe('role_permissions', () => {
  it('SQL e TypeScript concedem exatamente as mesmas permissões a cada papel', async () => {
    for (const role of ROLES) {
      const granted =
        role === 'colaborador_empresa' || role === 'agente' ? ['business.read_private'] : [];
      const { rows } = await t.db.query<{ p: string[] }>(
        `SELECT mc.role_permissions($1::mc.membership_role, $2::text[]) AS p`,
        [role, granted],
      );
      const sql = [...(rows[0]!.p ?? [])].sort();
      const ts = granted.length > 0 ? [...granted].sort() : [...ROLE_PERMISSIONS[role]].sort();
      expect(sql, role).toEqual(ts);
    }
  });
});

interface Scenario {
  name: string;
  role: Role;
  city: 'tdf' | 'neighbor' | null;
  business: 'A1' | 'N1' | null;
  permissions: Permission[];
  status?: MembershipStatus;
}

const SCENARIOS: Scenario[] = [
  { name: 'proprietário A1', role: 'proprietario', city: 'tdf', business: 'A1', permissions: [] },
  {
    name: 'proprietário N1',
    role: 'proprietario',
    city: 'neighbor',
    business: 'N1',
    permissions: [],
  },
  {
    name: 'colaborador só métricas',
    role: 'colaborador_empresa',
    city: 'tdf',
    business: 'A1',
    permissions: ['metrics.read_own'],
  },
  {
    name: 'colaborador edita',
    role: 'colaborador_empresa',
    city: 'tdf',
    business: 'A1',
    permissions: ['business.edit_profile', 'business.read_private'],
  },
  { name: 'moderador TdF', role: 'moderador', city: 'tdf', business: null, permissions: [] },
  { name: 'moderador global', role: 'moderador', city: null, business: null, permissions: [] },
  {
    name: 'moderador suspenso',
    role: 'moderador',
    city: 'tdf',
    business: null,
    permissions: [],
    status: 'suspenso',
  },
  { name: 'financeiro global', role: 'financeiro', city: null, business: null, permissions: [] },
  { name: 'financeiro TdF', role: 'financeiro', city: 'tdf', business: null, permissions: [] },
  { name: 'administrador', role: 'administrador', city: null, business: null, permissions: [] },
  {
    name: 'agente import',
    role: 'agente',
    city: null,
    business: null,
    permissions: ['import.run'],
  },
  {
    name: 'agente leitura TdF',
    role: 'agente',
    city: 'tdf',
    business: null,
    permissions: ['business.read_private'],
  },
  {
    name: 'operador regional TdF',
    role: 'operador_regional',
    city: 'tdf',
    business: null,
    permissions: [],
  },
  {
    name: 'operador regional vizinha',
    role: 'operador_regional',
    city: 'neighbor',
    business: null,
    permissions: [],
  },
];

const MEMBERSHIP_PERMISSIONS = PERMISSIONS.filter(
  (p) => !ANONYMOUS_PERMISSIONS.has(p) && !AUTHENTICATED_PERMISSIONS.has(p),
);

describe('can(): decisão idêntica no banco e na API', () => {
  it('matriz completa (papel × escopo × permissão × recurso × MFA)', async () => {
    const cities = { tdf: w.cities.tdf, neighbor: w.cities.neighbor };
    const businesses = { A1: w.biz.A1, N1: w.biz.N1 };
    const resources: { cityId: string | null; businessId: string | null }[] = [
      { cityId: w.cities.tdf, businessId: w.biz.A1 },
      { cityId: w.cities.tdf, businessId: w.biz.A2 },
      { cityId: w.cities.tdf, businessId: null },
      { cityId: w.cities.neighbor, businessId: w.biz.N1 },
      { cityId: w.cities.neighbor, businessId: null },
      { cityId: null, businessId: null },
    ];

    const mismatches: string[] = [];
    let compared = 0;
    let allowedCount = 0;

    for (const [index, scenario] of SCENARIOS.entries()) {
      // cria usuário + vínculo reais
      const userId = (
        await t.db.query<{ id: string }>(
          `INSERT INTO mc.users (email, kind) VALUES ($1, $2::mc.user_kind) RETURNING id`,
          [`paridade-${index}@exemplo.invalid`, scenario.role === 'agente' ? 'servico' : 'humano'],
        )
      ).rows[0]!.id;
      const cityId = scenario.city ? cities[scenario.city] : null;
      const businessId = scenario.business ? businesses[scenario.business] : null;
      await t.db.query(
        `INSERT INTO mc.memberships (user_id, role, city_id, business_id, permissions, status)
         VALUES ($1, $2::mc.membership_role, $3, $4, $5::text[], $6::mc.membership_status)`,
        [
          userId,
          scenario.role,
          cityId,
          businessId,
          scenario.permissions,
          scenario.status ?? 'ativo',
        ],
      );
      const membership: Membership = {
        role: scenario.role,
        cityId,
        businessId,
        permissions: scenario.permissions,
        status: scenario.status ?? 'ativo',
      };

      for (const mfa of [false, true]) {
        const actor: Actor = { userId, mfa, memberships: [membership] };
        await runInSession(t.db, { userId, mfa }, async (tx) => {
          for (const permission of MEMBERSHIP_PERMISSIONS) {
            for (const resource of resources) {
              const expected = can(actor, permission, resource).allowed;
              const { rows } = await tx.query<{ ok: boolean }>(
                `SELECT mc.can($1, $2::uuid, $3::uuid) AS ok`,
                [permission, resource.cityId, resource.businessId],
              );
              const actual = rows[0]!.ok;
              compared += 1;
              if (actual) allowedCount += 1;
              if (actual !== expected) {
                mismatches.push(
                  `${scenario.name} mfa=${mfa} ${permission} city=${resource.cityId ? 'sim' : 'nulo'} biz=${resource.businessId ? 'sim' : 'nulo'} → ts=${expected} sql=${actual}`,
                );
              }
            }
          }
        });
      }
    }

    expect(compared).toBeGreaterThan(1000);
    // sanidade: a matriz exercita permitidos E negados (não é um teste vácuo)
    expect(allowedCount).toBeGreaterThan(50);
    expect(allowedCount).toBeLessThan(compared);
    expect(mismatches).toEqual([]);
  });

  it('is_admin() só é verdadeiro com vínculo de administrador E MFA', async () => {
    const check = (userId: string, mfa: boolean) =>
      runInSession(
        t.db,
        { userId, mfa },
        async (tx) => (await tx.query<{ a: boolean }>('SELECT mc.is_admin() AS a')).rows[0]!.a,
      );
    expect(await check(w.users.admin, true)).toBe(true);
    expect(await check(w.users.admin, false)).toBe(false);
    expect(await check(w.users.modTdf, true)).toBe(false);
    expect(await check(w.users.consumer, true)).toBe(false);
  });
});
