import { describe, expect, it } from 'vitest';
import {
  PERMISSIONS,
  ROLES,
  ROLE_PERMISSIONS,
  allowedBusinessTargets,
  can,
  canTransitionBusiness,
  canTransitionClaim,
  decidePublication,
  membershipProblems,
  publishabilityProblems,
  situationFromRfbCode,
  toDisplayName,
  type Actor,
  type Membership,
  type Permission,
} from '../src';

const CITY_A = 'city-a';
const CITY_B = 'city-b';
const BIZ_1 = 'biz-1';
const BIZ_2 = 'biz-2';

const m = (p: Partial<Membership> & Pick<Membership, 'role'>): Membership => ({
  cityId: null,
  businessId: null,
  permissions: [],
  status: 'ativo',
  ...p,
});
const actor = (memberships: Membership[], mfa = true): Actor => ({
  userId: 'u1',
  mfa,
  memberships,
});
const anon: Actor = { userId: null, mfa: false, memberships: [] };

describe('RBAC', () => {
  it('visitante só lê o diretório público e pode sugerir correção', () => {
    expect(can(anon, 'directory.read_public').allowed).toBe(true);
    expect(can(anon, 'correction.request').allowed).toBe(true);
    for (const p of PERMISSIONS) {
      if (p === 'directory.read_public' || p === 'correction.request') continue;
      expect(can(anon, p, { cityId: CITY_A, businessId: BIZ_1 }).allowed, p).toBe(false);
    }
  });

  it('usuário autenticado sem vínculo só pode pedir reivindicação', () => {
    const consumer = actor([]);
    expect(can(consumer, 'claim.request').allowed).toBe(true);
    expect(
      can(consumer, 'business.edit_profile', { cityId: CITY_A, businessId: BIZ_1 }).allowed,
    ).toBe(false);
  });

  it('proprietário edita só a própria empresa', () => {
    const owner = actor([m({ role: 'proprietario', cityId: CITY_A, businessId: BIZ_1 })]);
    expect(can(owner, 'business.edit_profile', { cityId: CITY_A, businessId: BIZ_1 }).allowed).toBe(
      true,
    );
    expect(can(owner, 'business.edit_profile', { cityId: CITY_A, businessId: BIZ_2 }).allowed).toBe(
      false,
    );
    expect(can(owner, 'business.edit_profile', { cityId: CITY_B, businessId: BIZ_1 }).allowed).toBe(
      false,
    );
    expect(can(owner, 'business.moderate', { cityId: CITY_A, businessId: BIZ_1 }).allowed).toBe(
      false,
    );
  });

  it('colaborador só exerce as permissões concedidas, dentro do teto', () => {
    const collab = actor([
      m({
        role: 'colaborador_empresa',
        cityId: CITY_A,
        businessId: BIZ_1,
        permissions: ['metrics.read_own'],
      }),
    ]);
    expect(can(collab, 'metrics.read_own', { cityId: CITY_A, businessId: BIZ_1 }).allowed).toBe(
      true,
    );
    expect(
      can(collab, 'business.edit_profile', { cityId: CITY_A, businessId: BIZ_1 }).allowed,
    ).toBe(false);
    const overreach = m({
      role: 'colaborador_empresa',
      cityId: CITY_A,
      businessId: BIZ_1,
      permissions: ['billing.manage'],
    });
    expect(membershipProblems(overreach).length).toBeGreaterThan(0);
    expect(
      can(actor([overreach]), 'billing.manage', { cityId: CITY_A, businessId: BIZ_1 }).allowed,
    ).toBe(false);
  });

  it('moderador de uma cidade não enxerga outra e nunca acessa financeiro', () => {
    const mod = actor([m({ role: 'moderador', cityId: CITY_A })]);
    expect(can(mod, 'business.moderate', { cityId: CITY_A }).allowed).toBe(true);
    expect(can(mod, 'business.moderate', { cityId: CITY_B }).allowed).toBe(false);
    expect(can(mod, 'billing.read', { cityId: CITY_A }).allowed).toBe(false);
    expect(can(mod, 'billing.manage', { cityId: CITY_A }).allowed).toBe(false);
  });

  it('operador regional é sempre territorial; vínculo global é inválido e não concede nada', () => {
    const regional = m({ role: 'operador_regional', cityId: null });
    expect(membershipProblems(regional)).toContain('papel exige city_id');
    expect(can(actor([regional]), 'business.moderate', { cityId: CITY_A }).allowed).toBe(false);
    const ok = actor([m({ role: 'operador_regional', cityId: CITY_A })]);
    expect(can(ok, 'business.moderate', { cityId: CITY_A }).allowed).toBe(true);
    expect(can(ok, 'business.moderate', { cityId: CITY_B }).allowed).toBe(false);
  });

  it('equipe NUTEF com vínculo global alcança todas as cidades', () => {
    const staff = actor([m({ role: 'moderador', cityId: null })]);
    expect(can(staff, 'business.moderate', { cityId: CITY_A }).allowed).toBe(true);
    expect(can(staff, 'business.moderate', { cityId: CITY_B }).allowed).toBe(true);
  });

  it('administrador exige MFA e é global', () => {
    const admin = m({ role: 'administrador' });
    expect(can(actor([admin], false), 'city.manage', { cityId: CITY_A })).toEqual({
      allowed: false,
      reason: 'exige MFA',
    });
    expect(can(actor([admin], true), 'role.manage', { cityId: CITY_A }).allowed).toBe(true);
    expect(membershipProblems(m({ role: 'administrador', cityId: CITY_A }))).toContain(
      'administrador é global (city_id nulo)',
    );
  });

  it('financeiro exige MFA e não modera', () => {
    const fin = m({ role: 'financeiro' });
    expect(can(actor([fin], false), 'billing.manage', { cityId: CITY_A }).allowed).toBe(false);
    expect(can(actor([fin], true), 'billing.manage', { cityId: CITY_A }).allowed).toBe(true);
    expect(can(actor([fin], true), 'business.moderate', { cityId: CITY_A }).allowed).toBe(false);
  });

  it('agente só faz o que foi concedido e jamais aprova, cobra ou concede papéis', () => {
    const agent = m({ role: 'agente', permissions: ['import.run'] });
    expect(can(actor([agent], false), 'import.run', { cityId: CITY_A }).allowed).toBe(true);
    for (const p of [
      'business.moderate',
      'claim.decide',
      'billing.manage',
      'role.manage',
      'city.manage',
    ] as Permission[]) {
      expect(can(actor([agent], false), p, { cityId: CITY_A }).allowed, p).toBe(false);
    }
    const greedy = m({ role: 'agente', permissions: ['role.manage'] });
    expect(membershipProblems(greedy).length).toBeGreaterThan(0);
  });

  it('vínculo suspenso ou revogado não concede nada', () => {
    for (const status of ['suspenso', 'revogado'] as const) {
      const a = actor([m({ role: 'moderador', cityId: CITY_A, status })]);
      expect(can(a, 'business.moderate', { cityId: CITY_A }).allowed).toBe(false);
    }
  });

  it('invariante: só financeiro (e proprietário, no próprio negócio) toca em cobrança; só administrador gere papéis', () => {
    const withBilling = ROLES.filter((r) => ROLE_PERMISSIONS[r].has('billing.manage'));
    expect(withBilling).toEqual(['financeiro']);
    const withRoleManage = ROLES.filter((r) => ROLE_PERMISSIONS[r].has('role.manage'));
    expect(withRoleManage).toEqual(['administrador']);
    const withBillingRead = ROLES.filter((r) => ROLE_PERMISSIONS[r].has('billing.read'));
    expect(withBillingRead.sort()).toEqual(['financeiro', 'proprietario']);
  });

  it('papel empresarial exige business_id e os demais o proíbem', () => {
    expect(membershipProblems(m({ role: 'proprietario', cityId: CITY_A }))).toContain(
      'papel empresarial exige business_id',
    );
    expect(
      membershipProblems(m({ role: 'moderador', cityId: CITY_A, businessId: BIZ_1 })),
    ).toContain('business_id só vale para papel empresarial');
  });
});

describe('estados do cadastro', () => {
  it('permite despublicação imediata, mas arquivado nunca volta direto a publicado', () => {
    expect(canTransitionBusiness('publicado', 'suspenso')).toBe(true);
    expect(canTransitionBusiness('importado', 'publicado')).toBe(false);
    expect(canTransitionBusiness('arquivado', 'publicado')).toBe(false);
    expect(canTransitionBusiness('arquivado', 'em_revisao')).toBe(true);
    expect(allowedBusinessTargets('em_revisao')).toEqual(['publicado', 'arquivado']);
  });

  it('reivindicação: ninguém assume perfil sem passar por pendente', () => {
    expect(canTransitionClaim('nao_reivindicado', 'reivindicado')).toBe(false);
    expect(canTransitionClaim('nao_reivindicado', 'reivindicacao_pendente')).toBe(true);
    expect(canTransitionClaim('reivindicacao_pendente', 'reivindicado')).toBe(true);
    expect(canTransitionClaim('rejeitado', 'verificado')).toBe(false);
  });

  it('perfil útil exige nome, categoria, cidade pública e endereço ou contato', () => {
    const ok = {
      name: 'Padaria Modelo',
      categoryCount: 1,
      cityIsPublic: true,
      hasPublishableAddress: true,
      hasPublishableContact: false,
      suppressed: false,
    };
    expect(publishabilityProblems(ok)).toEqual([]);
    expect(publishabilityProblems({ ...ok, name: null })).toContain('sem nome');
    expect(publishabilityProblems({ ...ok, categoryCount: 0 })).toContain('sem categoria');
    expect(publishabilityProblems({ ...ok, cityIsPublic: false })).toContain(
      'cidade ainda não pública',
    );
    expect(publishabilityProblems({ ...ok, hasPublishableAddress: false })).toHaveLength(1);
    expect(publishabilityProblems({ ...ok, suppressed: true })[0]).toMatch(/suprimido/);
  });
});

describe('política de publicação (privacidade)', () => {
  const base = {
    legalName: 'PADARIA E CONFEITARIA SÃO JOSÉ LTDA',
    tradeName: 'PADARIA SÃO JOSÉ',
    legalNatureCode: '2062',
    isMei: false,
    situation: 'ativa' as const,
    address: { street: 'AVENIDA TEOTÔNIO VILELA', postalCode: '45995000', neighborhood: 'CENTRO' },
    hasPhone: true,
    hasEmail: true,
  };

  it('pessoa jurídica ativa vira candidato com nome e endereço publicáveis', () => {
    const d = decidePublication(base);
    expect(d.eligible).toBe(true);
    expect(d.quarantine).toBe(false);
    expect(d.displayName).toBe('Padaria São José');
    expect(d.fields.name.publish).toBe(true);
    expect(d.fields.address.publish).toBe(true);
  });

  it('telefone e e-mail do cadastro NÃO são publicados sem confirmação do comerciante', () => {
    const d = decidePublication(base);
    expect(d.fields.phone).toEqual({ publish: false, reason: 'contato_cadastral_nao_confirmado' });
    expect(d.fields.email).toEqual({ publish: false, reason: 'contato_cadastral_nao_confirmado' });
  });

  it('baixada, inapta ou suspensa não é elegível', () => {
    for (const situation of ['baixada', 'inapta', 'suspensa', 'nula', 'desconhecida'] as const) {
      const d = decidePublication({ ...base, situation });
      expect(d.eligible, situation).toBe(false);
    }
  });

  it('MEI com CPF na razão social e sem nome fantasia: nada pessoal é publicado', () => {
    const d = decidePublication({
      ...base,
      legalName: 'MARIA DA SILVA 12345678901',
      tradeName: null,
      legalNatureCode: '2135',
      isMei: true,
    });
    expect(d.eligible).toBe(true);
    expect(d.quarantine).toBe(true);
    expect(d.displayName).toBeNull();
    expect(d.fields.name.publish).toBe(false);
    expect(d.fields.address.publish).toBe(false);
    expect(d.flags).toContain('cpf_na_razao_social');
    expect(d.flags).toContain('possivel_pessoa_fisica');
  });

  it('MEI com nome fantasia publica o nome fantasia, mas não o endereço (pode ser residência)', () => {
    const d = decidePublication({
      ...base,
      legalName: 'JOSE PEREIRA 98765432100',
      tradeName: 'SALÃO DO ZÉ',
      legalNatureCode: '2135',
      isMei: true,
    });
    expect(d.displayName).toBe('Salão do Zé');
    expect(d.fields.name.publish).toBe(true);
    expect(d.fields.address).toEqual({
      publish: false,
      reason: 'endereco_possivelmente_residencial',
    });
    expect(d.quarantine).toBe(true);
  });

  it('MEI nunca vira candidato da importação: motivo explícito "só com o dono" (decisão de 29/11/2026)', () => {
    const d = decidePublication({
      ...base,
      legalName: 'ANA LIMA 11122233344',
      tradeName: 'DOCES DA ANA',
      isMei: true,
    });
    expect(d.quarantine).toBe(true);
    expect(d.reasons[0]).toBe('mei_so_com_o_dono');
    // Empresa comum (não MEI) com os mesmos dados de nome segue candidata.
    const pj = decidePublication({ ...base, tradeName: 'DOCES DA ANA', isMei: false });
    expect(pj.reasons).not.toContain('mei_so_com_o_dono');
  });

  it('nome fantasia que contém CPF nunca é usado', () => {
    const d = decidePublication({
      ...base,
      tradeName: 'LOJA 12345678901',
      legalName: 'COMERCIO EXEMPLO LTDA',
    });
    expect(d.displayName).toBe('Comercio Exemplo');
    expect(d.displayName).not.toMatch(/\d{11}/);
  });

  it('endereço incompleto não bloqueia o candidato, mas não é publicado', () => {
    const d = decidePublication({
      ...base,
      address: { street: null, postalCode: null, neighborhood: null },
    });
    expect(d.eligible).toBe(true);
    expect(d.fields.address).toEqual({ publish: false, reason: 'endereco_incompleto' });
  });

  it('falida ou em liquidação (pelo nome) não é elegível, nem com situação ativa (decisão de 29/11/2026)', () => {
    for (const legalName of [
      'COMERCIO EXEMPLO LTDA - MASSA FALIDA',
      'MASSA FALIDA DE COMERCIO EXEMPLO LTDA',
      'COMERCIO EXEMPLO LTDA FALIDA',
      'COOPERATIVA AGRICOLA EXEMPLO EM LIQUIDACAO',
      'BANCO EXEMPLO S.A. EM LIQUIDAÇÃO EXTRAJUDICIAL',
    ]) {
      const d = decidePublication({ ...base, legalName, tradeName: null });
      expect(d.eligible, legalName).toBe(false);
      expect(d.reasons, legalName).toEqual(['nome_indica_encerramento']);
      expect(d.displayName, legalName).toBeNull();
    }
    // Só no nome fantasia também vale.
    const fantasia = decidePublication({ ...base, tradeName: 'PADARIA SÃO JOSÉ (FALIDA)' });
    expect(fantasia.eligible).toBe(false);
    // "Em liquidação" no nome fantasia é promoção, não situação da empresa; "recuperação judicial" segue funcionando.
    expect(decidePublication({ ...base, tradeName: 'TUDO EM LIQUIDAÇÃO' }).eligible).toBe(true);
    expect(
      decidePublication({ ...base, legalName: 'COMERCIO EXEMPLO LTDA EM RECUPERACAO JUDICIAL' })
        .eligible,
    ).toBe(true);
  });

  it('converte situação cadastral da Receita', () => {
    expect(situationFromRfbCode('02')).toBe('ativa');
    expect(situationFromRfbCode('2')).toBe('ativa');
    expect(situationFromRfbCode('08')).toBe('baixada');
    expect(situationFromRfbCode('4')).toBe('inapta');
    expect(situationFromRfbCode('3')).toBe('suspensa');
    expect(situationFromRfbCode('01')).toBe('nula');
    expect(situationFromRfbCode('99')).toBe('desconhecida');
  });

  it('formata nome de exibição e remove sufixo societário e CPF', () => {
    expect(toDisplayName('AUTO PEÇAS DO JOÃO E FILHOS LTDA ME', { stripLegalSuffix: true })).toBe(
      'Auto Peças do João e Filhos',
    );
    expect(toDisplayName('JOSE 12345678901')).toBe('Jose');
  });
});
