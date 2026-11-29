/**
 * Textos dos e-mails (pt-BR, texto puro). O assunto nunca leva dado digitado por usuário (nome de empresa, motivo):
 * só o corpo, e sem quebra de linha nem caractere de controle vindo de fora.
 */
import type { MailMessage } from './mailer';

const SIGNATURE =
  '\n\n—\nMinhaCidade360\nMensagem automática: por favor, não responda a este e-mail.';

/** Uma linha de texto vinda de fora: sem caracteres de controle nem quebras, com tamanho limitado. */
export function oneLine(value: unknown, max = 200): string {
  const s = typeof value === 'string' ? value : '';
  // eslint-disable-next-line no-control-regex -- é exatamente o que se quer remover
  const clean = s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

const hello = (name: string | null | undefined) => {
  const n = oneLine(name, 80);
  return n ? `Olá, ${n}.` : 'Olá.';
};

export const verifyEmailMessage = (to: string, name: string | null, link: string): MailMessage => ({
  to,
  subject: 'Confirme seu e-mail no MinhaCidade360',
  text:
    `${hello(name)}\n\n` +
    'Para confirmar que este e-mail é seu, abra o link abaixo e toque em "Confirmar meu e-mail" ' +
    '(o link vale por 48 horas e uma única vez):\n\n' +
    `${link}\n\n` +
    'Se você não criou uma conta no MinhaCidade360, ignore esta mensagem: nada será feito.' +
    SIGNATURE,
});

export const resetPasswordMessage = (
  to: string,
  name: string | null,
  link: string,
): MailMessage => ({
  to,
  subject: 'Redefinir sua senha no MinhaCidade360',
  text:
    `${hello(name)}\n\n` +
    'Recebemos um pedido para criar uma nova senha na sua conta do MinhaCidade360. ' +
    'Para escolher a nova senha, abra o link abaixo (vale por 30 minutos e uma única vez):\n\n' +
    `${link}\n\n` +
    'Ao trocar a senha, todos os acessos abertos da conta são encerrados.\n\n' +
    'Se não foi você, ignore esta mensagem: sua senha continua a mesma.' +
    SIGNATURE,
});

const FIELD_LABEL: Record<string, string> = {
  nome: 'nome',
  categoria: 'categoria',
  endereco: 'endereço',
  contato: 'contato',
  horario: 'horário',
  descricao: 'descrição',
  fechou: 'informação de que fechou',
  outro: 'outra informação',
};

export type OutboxKind = 'posse_decidida' | 'correcao_decidida' | 'denuncia_decidida';

/** Aviso de decisão da moderação. `site` = endereço público sem barra no fim. */
export function decisionMessage(
  kind: OutboxKind,
  payload: Record<string, unknown>,
  to: string,
  name: string | null,
  site: string,
): MailMessage {
  const company = oneLine(payload.empresa, 120) || 'a empresa';
  const reason = oneLine(payload.motivo, 500);
  const status = String(payload.situacao ?? '');
  const requests = `${site}/conta/pedidos`;
  const why = reason ? `\n\nMotivo informado pela moderação: ${reason}` : '';

  if (kind === 'posse_decidida') {
    const approved = status === 'aprovada';
    return {
      to,
      subject: 'Seu pedido de posse de perfil foi analisado',
      text:
        `${hello(name)}\n\n` +
        (approved
          ? `Seu pedido para administrar o perfil de "${company}" foi APROVADO. ` +
            `Você já pode editar o perfil pela sua conta: ${site}/conta`
          : `Seu pedido para administrar o perfil de "${company}" não foi aprovado.${why}\n\n` +
            `Se quiser, você pode enviar um novo pedido com outros documentos. Veja seus pedidos em: ${requests}`) +
        SIGNATURE,
    };
  }
  if (kind === 'correcao_decidida') {
    const field = FIELD_LABEL[String(payload.campo ?? '')] ?? 'informação';
    const accepted = status === 'aceita';
    return {
      to,
      subject: 'Sua sugestão de correção foi analisada',
      text:
        `${hello(name)}\n\n` +
        (accepted
          ? `A correção que você sugeriu (${field}) no perfil de "${company}" foi ACEITA. Obrigado por ajudar a manter a cidade em dia.`
          : `A correção que você sugeriu (${field}) no perfil de "${company}" não foi aceita.${why}`) +
        `\n\nVeja seus pedidos em: ${requests}` +
        SIGNATURE,
    };
  }
  // Denúncia: a nota da moderação é interna (não vai para quem denunciou).
  const upheld = status === 'procedente';
  return {
    to,
    subject: 'Sua denúncia foi analisada',
    text:
      `${hello(name)}\n\n` +
      (upheld
        ? `Analisamos a sua denúncia sobre o perfil de "${company}" e ela foi considerada PROCEDENTE: tomamos as providências. Obrigado por avisar.`
        : `Analisamos a sua denúncia sobre o perfil de "${company}" e não encontramos motivo para mudar o perfil agora. Obrigado por avisar.`) +
      `\n\nVeja seus pedidos em: ${requests}` +
      SIGNATURE,
  };
}
