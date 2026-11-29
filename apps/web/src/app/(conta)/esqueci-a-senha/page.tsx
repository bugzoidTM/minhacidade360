import type { Metadata } from 'next';
import { ForgotPasswordForm } from '../../../components/EmailForms';

export const metadata: Metadata = { title: 'Esqueci a senha' };

export default function EsqueciASenhaPage() {
  return (
    <>
      <h1>Esqueci a senha</h1>
      <ForgotPasswordForm />
    </>
  );
}
