/**
 * Envio de e-mail do sistema (decisão do dono de 29/11/2026: "ligar agora", custo R$ 0 — servidor de e-mail próprio
 * da Nutef, remetente `nao-responda@nutef.com`). Só texto puro: nada de HTML, rastreador ou imagem remota.
 *
 * Três formas:
 *  - `smtpMailer`: produção/staging. STARTTLS obrigatório na porta 587 e certificado conferido pelo nome
 *    (`tlsServername`), mesmo falando pela rede interna do Docker;
 *  - `MemoryMailer`: testes (guarda as mensagens, pode simular falha);
 *  - `consoleMailer`: só desenvolvimento local, escreve a mensagem no terminal (nunca em staging/produção).
 */
import { createTransport } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  readonly kind: 'smtp' | 'memoria' | 'console';
  send(message: MailMessage): Promise<void>;
  close?(): void;
}

export interface SmtpOptions {
  host: string;
  port: number;
  user?: string;
  password?: string;
  /** Nome conferido no certificado (ex.: mx.nutef.com quando o host é o serviço interno do Docker). */
  tlsServername?: string;
  /** Remetente, ex.: "MinhaCidade360 <nao-responda@nutef.com>". */
  from: string;
}

export function smtpMailer(o: SmtpOptions): Mailer {
  const transport = createTransport({
    host: o.host,
    port: o.port,
    secure: o.port === 465,
    requireTLS: o.port !== 465,
    auth: o.user ? { user: o.user, pass: o.password ?? '' } : undefined,
    tls: { servername: o.tlsServername ?? o.host, minVersion: 'TLSv1.2', rejectUnauthorized: true },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return {
    kind: 'smtp',
    async send(m) {
      await transport.sendMail({
        from: o.from,
        to: m.to,
        subject: m.subject,
        text: m.text,
        // Avisa aos servidores que é mensagem automática (sem resposta de férias de volta).
        headers: { 'Auto-Submitted': 'auto-generated' },
      });
    },
    close: () => transport.close(),
  };
}

export class MemoryMailer implements Mailer {
  readonly kind = 'memoria' as const;
  readonly sent: MailMessage[] = [];
  /** Quantos envios seguintes devem falhar (simula servidor fora do ar). */
  failNext = 0;
  async send(m: MailMessage): Promise<void> {
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('servidor de e-mail indisponível (simulado)');
    }
    this.sent.push(m);
  }
}

/** Desenvolvimento local: mostra a mensagem no terminal em vez de enviar. */
export const consoleMailer = (): Mailer => ({
  kind: 'console',
  async send(m) {
    console.log(`\n[e-mail local, não enviado] para ${m.to}\nAssunto: ${m.subject}\n\n${m.text}\n`);
  },
});
