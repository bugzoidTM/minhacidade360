'use client';

import { ClaimForm, MyClaims } from './ClaimForms';
import { CorrectionForm, MyFeedback, ReportForm } from './FeedbackForms';
import { ModerationPanel } from './ModerationQueues';
import { ProfileEditor } from './ProfileEditor';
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
    <AccountGate here="/conta/pedidos">
      {() => (
        <div className="mc-stack">
          <MyClaims justCreated={justCreated} />
          <MyFeedback />
        </div>
      )}
    </AccountGate>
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

export function CorrectionFormScreen({
  city,
  slug,
  businessName,
}: {
  city: string;
  slug: string;
  businessName: string;
}) {
  return (
    <AccountGate here={`/${city}/empresas/${slug}/corrigir`}>
      {() => <CorrectionForm city={city} slug={slug} businessName={businessName} />}
    </AccountGate>
  );
}

export function ReportFormScreen({
  city,
  slug,
  businessName,
}: {
  city: string;
  slug: string;
  businessName: string;
}) {
  return (
    <AccountGate here={`/${city}/empresas/${slug}/denunciar`}>
      {() => <ReportForm city={city} slug={slug} businessName={businessName} />}
    </AccountGate>
  );
}

export function ProfileEditorScreen({
  city,
  slug,
  explorer = null,
}: {
  city: string;
  slug: string;
  explorer?: string | null;
}) {
  return (
    <AccountGate here={`/conta/empresas/${city}/${slug}`}>
      {() => <ProfileEditor city={city} slug={slug} explorer={explorer} />}
    </AccountGate>
  );
}

export function ModerationScreen({
  city,
  cityName,
  cityPublic,
  explorer = null,
}: {
  city: string;
  cityName?: string;
  cityPublic: boolean;
  explorer?: string | null;
}) {
  return (
    <AccountGate here={`/moderacao/${city}`}>
      {() => (
        <ModerationPanel
          city={city}
          cityName={cityName}
          cityPublic={cityPublic}
          explorer={explorer}
        />
      )}
    </AccountGate>
  );
}
