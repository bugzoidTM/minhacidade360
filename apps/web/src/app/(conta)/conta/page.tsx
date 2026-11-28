import type { Metadata } from 'next';
import { AccountHome } from '../../../components/AccountHome';

export const metadata: Metadata = { title: 'Minha conta' };

export default function ContaPage() {
  return (
    <>
      <h1>Minha conta</h1>
      <AccountHome />
    </>
  );
}
