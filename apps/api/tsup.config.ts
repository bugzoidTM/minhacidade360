import { defineConfig } from 'tsup';

// Gera um único dist/server.js; os pacotes do workspace (TS) entram no bundle, o resto fica externo.
export default defineConfig({
  // server = a API; migrate = o CLI de migração/seed do banco (job de deploy), no mesmo artefato.
  // etl = importação do CNPJ/sintético (job sob demanda, fora do pico), mesma imagem.
  entry: {
    server: 'src/server.ts',
    migrate: '../../packages/db/src/cli.ts',
    etl: '../../packages/etl/src/cli.ts',
    // auth = CLI do operador (1º administrador, redefinir senha, remover 2º fator).
    auth: 'src/cli-auth.ts',
  },
  format: ['esm'],
  target: 'node24',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // Leitor do recorte PMTiles do geocodificador do ETL (`enriquecer`): JS puro, entra no bundle — a imagem só
  // instala as dependências de produção da API.
  noExternal: [
    /^@mc360\//,
    'pmtiles',
    'fflate',
    'pbf',
    '@mapbox/vector-tile',
    '@mapbox/point-geometry',
  ],
  // @mc360/db importa 'pg' dinamicamente em testing.ts, que a API nunca carrega.
  external: ['pg', '@electric-sql/pglite', '@electric-sql/pglite-postgis'],
});
