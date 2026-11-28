'use client';

import { ClaimForm, MyClaims } from './ClaimForms';
import { ModerationQueue } from './Moderation';
import { SecurityPanel } from './Security';
import { AccountGate } from './session';

/** Envoltórios cliente das telas: o porteiro (AccountGate) + o componente, para as páginas ficarem enxutas. */

export function SecurityScreen({ next }: { next?: string }) {
  const here = next ? `/conta/seguranca?next=${encodeURIComponent(next)}` : '/conta/seguranca';
  return (
    <AccountGate here={here} allow={['nao_exigido', 'verificado', 'cadastro_obrigatorio']}>
      {(session, reload) => <SecurityPanel session={session} next={next} onChanged={reload} />}
    </AccountGate>
  );
}

export function ClaimsScreen({ justCreated }: { justCreated: boolean }) {
  return (
    <AccountGate here="/conta/pedidos">{() => <MyClaims justCreated={justCreated} />}</AccountGate>
  );
}

export function ClaimFormScreen({
  city,
  slug,
  businessName,
}: {
  city: string;
  slug: string;
  businessName: string;
}) {
  return (
    <AccountGate here={`/${city}/empresas/${slug}/reivindicar`}>
      {() => <ClaimForm city={city} slug={slug} businessName={businessName} />}
    </AccountGate>
  );
}

export function ModerationScreen({ city, cityName }: { city: string; cityName: string }) {
  return (
    <AccountGate here={`/moderacao/${city}`}>
      {() => <ModerationQueue city={city} cityName={cityName} />}
    </AccountGate>
  );
}
