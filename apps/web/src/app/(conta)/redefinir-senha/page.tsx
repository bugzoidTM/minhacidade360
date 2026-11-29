import type { Metadata } from 'next';
import { ResetPasswordForm } from '../../../components/EmailForms';

export const metadata: Metadata = { title: 'Criar nova senha', referrer: 'no-referrer' };

export default function RedefinirSenhaPage() {
  return (
    <>
      <h1>Criar nova senha</h1>
      <ResetPasswordForm />
    </>
  );
}
