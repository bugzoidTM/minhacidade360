import type { Metadata } from 'next';
import type { ReactNode } from 'react';

/** Telas de conta e de moderação: pessoais e restritas, nunca entram em buscador (mesmo com a indexação liberada). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function ContaLayout({ children }: { children: ReactNode }) {
  return <main className="mc-container page">{children}</main>;
}
