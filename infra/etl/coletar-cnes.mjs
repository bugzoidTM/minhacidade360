#!/usr/bin/env node
/**
 * Coleta mínima do CNES (Ministério da Saúde, API de dados abertos) de UM município, para verificar candidatos por
 * fonte oficial (ETL `enriquecer --oficial-cnes`; ADR 0017). Uso: node infra/etl/coletar-cnes.mjs <IBGE-6-dígitos> <saída.json>
 * (Teixeira de Freitas = 293135). Dado público; telefone e e-mail da resposta são DESCARTADOS aqui (minimização).
 */
import { writeFileSync } from 'node:fs';

const municipio = process.argv[2];
const saida = process.argv[3];
const base = 'https://apidadosabertos.saude.gov.br/cnes/estabelecimentos';
const todos = [];
for (let offset = 0; offset < 5000; offset += 20) {
  const url = `${base}?codigo_municipio=${municipio}&limit=20&offset=${offset}`;
  let corpo;
  for (let tentativa = 1; ; tentativa++) {
    const r = await fetch(url, { headers: { 'user-agent': 'mc360-etl' } });
    if (r.ok) {
      corpo = await r.json();
      break;
    }
    if (tentativa >= 3) throw new Error(`HTTP ${r.status} em offset ${offset}`);
    await new Promise((ok) => setTimeout(ok, 5000));
  }
  const lista = corpo.estabelecimentos ?? [];
  for (const e of lista)
    todos.push({
      cnes: e.codigo_cnes,
      cnpj: e.numero_cnpj ?? null,
      cnpjMantenedora: e.numero_cnpj_entidade ?? null,
      nomeFantasia: e.nome_fantasia ?? null,
      tipoUnidade: e.codigo_tipo_unidade ?? null,
      desabilitado: e.codigo_motivo_desabilitacao_estabelecimento ?? null,
      logradouro: e.endereco_estabelecimento ?? null,
      numero: e.numero_estabelecimento ?? null,
      bairro: e.bairro_estabelecimento ?? null,
      cep: e.codigo_cep_estabelecimento ?? null,
      lat: e.latitude_estabelecimento_decimo_grau ?? null,
      lng: e.longitude_estabelecimento_decimo_grau ?? null,
    });
  process.stdout.write(`${offset + lista.length} `);
  if (lista.length < 20) break;
  await new Promise((ok) => setTimeout(ok, 1000));
}
writeFileSync(
  saida,
  JSON.stringify({
    fonte: 'CNES — Ministério da Saúde, API de dados abertos (apidadosabertos.saude.gov.br)',
    municipio,
    coletadoEm: new Date().toISOString(),
    campos: 'identificação, endereço e coordenadas (telefone e e-mail descartados na coleta)',
    estabelecimentos: todos,
  }),
);
console.log(`\n${todos.length} estabelecimentos → ${saida}`);
