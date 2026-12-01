/**
 * Worker do mapa-base (F1B-09): baixa os ladrilhos do recorte (PMTiles, mesma origem), decodifica e monta as malhas
 * fora da thread principal. Entrega em DUAS levas para o mapa aparecer por partes:
 *   1. visão ampla (z11): vias principais e água da cidade toda — chega primeiro;
 *   2. detalhe (z14) perto das empresas: ruas locais, quadras e prédios.
 */
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import { ConstrutorDeMalhas, ladrilhos, lerLadrilho, type Lote } from './malha';

export interface PedidoMapaBase {
  url: string;
  foco: [number, number];
  raioGraus: number;
}
export type RespostaMapaBase =
  | { tipo: 'lote'; etapa: 'ampla' | 'detalhe'; lote: Lote; ladrilhos: number; bytes: number }
  | { tipo: 'fim'; ladrilhos: number; bytes: number }
  | { tipo: 'erro'; mensagem: string };

async function montar(
  arquivo: PMTiles,
  z: number,
  lista: [number, number][],
  detalhado: boolean,
): Promise<{ c: ConstrutorDeMalhas; ladrilhos: number; bytes: number }> {
  const c = new ConstrutorDeMalhas();
  let n = 0;
  let bytes = 0;
  await Promise.all(
    lista.map(async ([x, y]) => {
      let t;
      try {
        t = await arquivo.getZxy(z, x, y);
      } catch {
        return;
      }
      if (!t) return;
      n++;
      bytes += t.data.byteLength;
      lerLadrilho(new VectorTile(new PbfReader(new Uint8Array(t.data))), x, y, z, detalhado, c);
    }),
  );
  return { c, ladrilhos: n, bytes };
}

const enviar = (r: RespostaMapaBase, transferiveis: ArrayBuffer[] = []) =>
  (self as unknown as { postMessage: (m: unknown, t: ArrayBuffer[]) => void }).postMessage(
    r,
    transferiveis,
  );

self.onmessage = async (e: MessageEvent<PedidoMapaBase>) => {
  const { url, foco, raioGraus } = e.data;
  try {
    const arquivo = new PMTiles(url);
    const cab = await arquivo.getHeader();
    const tudo: [number, number, number, number] = [cab.minLon, cab.minLat, cab.maxLon, cab.maxLat];
    const perto: [number, number, number, number] = [
      foco[0] - raioGraus,
      foco[1] - raioGraus,
      foco[0] + raioGraus,
      foco[1] + raioGraus,
    ];
    let total = 0;
    let bytes = 0;
    const ampla = await montar(arquivo, 11, ladrilhos(tudo, 11), false);
    total += ampla.ladrilhos;
    bytes += ampla.bytes;
    const a = ampla.c.finalizar();
    enviar(
      { tipo: 'lote', etapa: 'ampla', lote: a.lote, ladrilhos: total, bytes },
      a.transferiveis,
    );
    const detalhe = await montar(arquivo, 14, ladrilhos(perto, 14), true);
    total += detalhe.ladrilhos;
    bytes += detalhe.bytes;
    const d = detalhe.c.finalizar();
    enviar(
      { tipo: 'lote', etapa: 'detalhe', lote: d.lote, ladrilhos: total, bytes },
      d.transferiveis,
    );
    enviar({ tipo: 'fim', ladrilhos: total, bytes });
  } catch (erro) {
    enviar({ tipo: 'erro', mensagem: erro instanceof Error ? erro.message : String(erro) });
  }
};
