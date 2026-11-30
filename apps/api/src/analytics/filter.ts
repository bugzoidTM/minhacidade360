/**
 * Filtro e deduplicação das métricas de uso (F1-07c, ADR 0015) — tudo EM MEMÓRIA, nada persiste:
 *  - robôs e ferramentas (pelo User-Agent) e pedidos que não vêm da própria página (Sec-Fetch-Site) não contam;
 *  - quem pede para não ser acompanhado (Sec-GPC / DNT) não conta;
 *  - a mesma pessoa vendo o mesmo perfil (ou iniciando o mesmo contato) conta UMA vez por dia: a chave é um hash com um
 *    SAL ALEATÓRIO QUE TROCA TODO DIA e só existe na memória do processo — não dá para refazer a chave depois, nem
 *    ligar um dia ao outro, nem descobrir o IP a partir dela.
 */
import { createHash, randomBytes } from 'node:crypto';

const BOT =
  /bot\b|bot\/|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|whatsapp|telegram|curl|wget|python|httpclient|okhttp|node-fetch|undici|axios|go-http|java\/|libwww|scrapy|phantom|selenium|puppeteer|playwright/i;

export interface RequestSignals {
  userAgent: string | undefined;
  secFetchSite: string | undefined;
  gpc: string | undefined;
  dnt: string | undefined;
}

/** O pedido parece de uma pessoa, vindo da própria página, sem pedir para não ser acompanhada? */
export function countable(s: RequestSignals): boolean {
  if (s.gpc === '1' || s.dnt === '1') return false;
  if (s.secFetchSite !== 'same-origin') return false;
  const ua = s.userAgent ?? '';
  return ua.length >= 20 && !BOT.test(ua);
}

const dayIn = (timeZone: string, at: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(at); // AAAA-MM-DD

export class DailyDedup {
  private day = '';
  private salt = randomBytes(32);
  private readonly seen = new Set<string>();

  constructor(
    private readonly max = 200_000,
    private readonly now: () => Date = () => new Date(),
    private readonly timeZone = 'America/Bahia',
  ) {}

  /** Verdadeiro na 1ª vez do dia para estas partes; depois, falso. Acima do teto, falso (não infla a conta). */
  first(parts: readonly string[]): boolean {
    const today = dayIn(this.timeZone, this.now());
    if (today !== this.day) {
      this.day = today;
      this.salt = randomBytes(32); // o sal de ontem some: as chaves de ontem não são recalculáveis
      this.seen.clear();
    }
    if (this.seen.size >= this.max) return false;
    const key = createHash('sha256')
      .update(this.salt)
      .update(parts.join('\u0000'))
      .digest('base64url')
      .slice(0, 22);
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    return true;
  }

  get size(): number {
    return this.seen.size;
  }
}
