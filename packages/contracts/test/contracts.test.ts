import { describe, expect, it } from 'vitest';
import { CityConfig, ErrorResponse, HealthResponse, ReadyResponse } from '../src';

describe('contratos', () => {
  it('saúde e prontidão aceitam o formato esperado e rejeitam o inválido', () => {
    expect(
      HealthResponse.safeParse({ status: 'ok', service: 'api', version: '0.0.0', uptimeSeconds: 1 })
        .success,
    ).toBe(true);
    expect(
      HealthResponse.safeParse({ status: 'up', service: 'api', version: '0', uptimeSeconds: 1 })
        .success,
    ).toBe(false);
    expect(
      ReadyResponse.safeParse({
        status: 'ready',
        checks: { db: 'ok' },
        schemaVersion: '0008',
        problems: [],
      }).success,
    ).toBe(true);
    expect(
      ReadyResponse.safeParse({
        status: 'ready',
        checks: { db: 'talvez' },
        schemaVersion: null,
        problems: [],
      }).success,
    ).toBe(false);
    expect(
      ErrorResponse.safeParse({ error: { code: 'x', message: 'y', requestId: 'r' } }).success,
    ).toBe(true);
  });

  it('config de cidade: valida o código da Receita e preserva chaves extras', () => {
    const ok = CityConfig.parse({
      rfb_municipality_code: '4321',
      features: { mapa3d: false },
      custom: 1,
    });
    expect(ok).toMatchObject({ rfb_municipality_code: '4321', custom: 1 });
    expect(CityConfig.safeParse({ rfb_municipality_code: 'abc' }).success).toBe(false);
    expect(CityConfig.safeParse({ rfb_municipality_code: null }).success).toBe(true); // ainda não conferido
    expect(CityConfig.safeParse({}).success).toBe(true);
    expect(CityConfig.safeParse({ features: { x: 'sim' } }).success).toBe(false);
  });
});
