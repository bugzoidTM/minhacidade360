#!/usr/bin/env node
/**
 * Sonda EXTERNA de disponibilidade (meta do PRD: 99,5% medido por sonda externa). Sem dependências.
 *   PROBE_TARGETS="web=https://host/healthz,api=https://host/api/readyz" node probe.mjs
 *   node probe.mjs web=https://host/healthz api=https://host/api/readyz
 * Saída: uma linha JSON por alvo + resumo. Código de saída 1 se algum alvo falhar.
 * Rodar de FORA da VPS (outro provedor/PC) por agendador (ex.: a cada 1 min); o histórico do
 * agendador decide o % de disponibilidade. Alertas (Telegram/e-mail) são plugados à saída por quem
 * agenda — esta sonda não guarda nem envia nenhum segredo.
 */
const raw =
  process.argv.slice(2).length > 0
    ? process.argv.slice(2)
    : (process.env.PROBE_TARGETS ?? '').split(',');
const targets = raw
  .map((t) => t.trim())
  .filter(Boolean)
  .map((t) => {
    const i = t.indexOf('=');
    return i > 0 ? { name: t.slice(0, i), url: t.slice(i + 1) } : { name: t, url: t };
  });

if (targets.length === 0) {
  console.error('Informe alvos: nome=url (argumentos ou PROBE_TARGETS).');
  process.exit(2);
}

const timeoutMs = Number(process.env.PROBE_TIMEOUT_MS ?? 5000);
let failed = 0;
for (const { name, url } of targets) {
  const started = performance.now();
  let result;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' });
    result = { ok: res.ok, status: res.status };
  } catch (error) {
    result = { ok: false, status: 0, error: error instanceof Error ? error.name : 'erro' };
  }
  if (!result.ok) failed += 1;
  console.log(
    JSON.stringify({
      at: new Date().toISOString(),
      target: name,
      ...result,
      ms: Math.round(performance.now() - started),
    }),
  );
}
console.log(JSON.stringify({ resumo: { alvos: targets.length, falhas: failed } }));
process.exit(failed > 0 ? 1 : 0);
