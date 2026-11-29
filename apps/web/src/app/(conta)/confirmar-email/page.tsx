import type { Metadata } from 'next';
import { ConfirmEmail } from '../../../components/EmailForms';

export const metadata: Metadata = { title: 'Confirmar e-mail', referrer: 'no-referrer' };

export default function ConfirmarEmailPage() {
  return (
    <>
      <h1>Confirmar e-mail</h1>
      <ConfirmEmail />
    </>
  );
}
