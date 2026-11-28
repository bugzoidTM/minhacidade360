export const dynamic = 'force-dynamic';

/** Liveness do front (a sonda externa e o healthcheck do contêiner usam esta rota). */
export function GET() {
  return Response.json(
    { status: 'ok', service: 'minhacidade360-web' },
    { headers: { 'cache-control': 'no-store' } },
  );
}
