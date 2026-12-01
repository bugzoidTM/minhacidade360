/**
 * Fallback para aparelho fraco (F1B-08). Decide ANTES de carregar o Cesium se a visão 3D vale a pena; se não, a tela
 * oferece o mapa 2D/lista do guia (o caminho completo e acessível). Regras puras para poderem ser testadas.
 */
export interface SinaisDoAparelho {
  webgl2: boolean;
  /** GB, `navigator.deviceMemory` (só Chromium; ausente = desconhecido) */
  memoriaGb?: number;
  nucleos?: number;
  /** `?leve=1` no endereço */
  pedidoLeve: boolean;
  /** Economia de dados ligada (`navigator.connection.saveData`) */
  economiaDeDados?: boolean;
}

export type Capacidade =
  | { tresD: true }
  | { tresD: false; motivo: 'sem-webgl2' | 'pedido-leve' | 'pouca-memoria' | 'economia-de-dados' };

export function avaliarCapacidade(s: SinaisDoAparelho): Capacidade {
  if (s.pedidoLeve) return { tresD: false, motivo: 'pedido-leve' };
  if (!s.webgl2) return { tresD: false, motivo: 'sem-webgl2' };
  if (s.economiaDeDados) return { tresD: false, motivo: 'economia-de-dados' };
  // < 2 GB: o Cesium + texturas não cabem com folga. Núcleos não decidem sozinhos (só indicam).
  if (s.memoriaGb !== undefined && s.memoriaGb < 2)
    return { tresD: false, motivo: 'pouca-memoria' };
  return { tresD: true };
}

export const MOTIVO_TEXTO: Record<
  Exclude<Capacidade, { tresD: true }>['motivo'] | 'falha',
  string
> = {
  'sem-webgl2': 'Este navegador não oferece o recurso gráfico (WebGL 2) que a visão 3D precisa.',
  'pedido-leve': 'Você pediu a versão leve.',
  'pouca-memoria': 'Este aparelho tem pouca memória para a visão 3D.',
  'economia-de-dados': 'A economia de dados está ligada: a visão 3D baixaria vários megabytes.',
  falha: 'A visão 3D não conseguiu desenhar neste aparelho.',
};

/** Lê os sinais do navegador atual. */
export function sinaisDoNavegador(pedidoLeve: boolean): SinaisDoAparelho {
  let webgl2 = false;
  try {
    webgl2 = Boolean(document.createElement('canvas').getContext('webgl2'));
  } catch {
    webgl2 = false;
  }
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  return {
    webgl2,
    memoriaGb: nav.deviceMemory,
    nucleos: nav.hardwareConcurrency,
    pedidoLeve,
    economiaDeDados: nav.connection?.saveData,
  };
}

export const movimentoReduzido = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
