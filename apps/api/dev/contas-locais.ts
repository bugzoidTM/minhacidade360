/**
 * Contas só da API local (`dev-local.ts`) e dos testes E2E (`apps/e2e`): valores de TESTE, a base é em memória e some
 * ao encerrar. Nunca valem em staging nem em produção (lá as contas nascem pela CLI do operador).
 */
export const MODERATOR = {
  email: 'moderador@exemplo.test',
  name: 'Moda Moderadora',
  password: 'cavalo bateria grampo certo',
};

/** Administrador (abre e tira cidade do ar). O 1º login exige cadastrar o 2º fator, como em produção. */
export const ADMIN = {
  email: 'admin@exemplo.test',
  name: 'Ada Administradora',
  password: 'farol janela tinta norte',
};
