/**
 * Mapa-base do Explorer (F1B-03, otimizado na F1B-09): o MESMO recorte PMTiles/OpenStreetMap do guia (ADR 0003),
 * servido pela nossa origem em /tiles e transformado em malhas prontas num worker (`mapaBase.worker.ts` + `malha.ts`).
 * Esta parte só cria o worker e repassa cada leva (visão ampla, depois o detalhe) para a cena desenhar.
 *
 * Nenhum serviço de imagem, terreno ou 3D de terceiros. O recorte não é alterado nem misturado com dados das empresas,
 * e nada derivado dele é gravado ou distribuído: o processamento acontece no aparelho de quem abre o Explorer.
 */
import type { Lote } from './malha';
import type { PedidoMapaBase, RespostaMapaBase } from './mapaBase.worker';

export type { Lote } from './malha';

export interface ResumoMapaBase {
  ladrilhos: number;
  bytes: number;
}

export function carregarMapaBase(
  url: string,
  foco: [number, number],
  {
    raioGraus = 0.035,
    signal,
    aoLote,
  }: {
    raioGraus?: number;
    signal?: AbortSignal;
    aoLote: (lote: Lote, etapa: 'ampla' | 'detalhe') => void;
  },
): Promise<ResumoMapaBase> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./mapaBase.worker.ts', import.meta.url), { type: 'module' });
    const fim = () => worker.terminate();
    signal?.addEventListener(
      'abort',
      () => {
        fim();
        reject(signal.reason);
      },
      { once: true },
    );
    worker.onerror = (e) => {
      fim();
      reject(new Error(e.message || 'falha no worker do mapa-base'));
    };
    worker.onmessage = (e: MessageEvent<RespostaMapaBase>) => {
      const r = e.data;
      if (r.tipo === 'lote') aoLote(r.lote, r.etapa);
      else if (r.tipo === 'fim') {
        fim();
        resolve({ ladrilhos: r.ladrilhos, bytes: r.bytes });
      } else {
        fim();
        reject(new Error(r.mensagem));
      }
    };
    const pedido: PedidoMapaBase = { url: new URL(url, location.href).href, foco, raioGraus };
    worker.postMessage(pedido);
  });
}
