/**
 * Visão compartilhável por link (F1B-07). Usa o protocolo de fio do God's Eye View (`share/wire.js`: campos
 * tag-comprimento-valor, base64url e CRC-8) com uma TABELA DE CAMPOS NOSSA — o codec de visão do original carrega o
 * estado das camadas dele, que não existem aqui.
 *
 *   byte 0 = versão (1) · campos · último byte = CRC-8 de tudo antes dele
 *
 * Campo novo = número novo (nunca reaproveitar): decodificadores antigos pulam o que não conhecem. Link adulterado,
 * truncado ou fora de faixa ⇒ `null` (a tela abre na visão padrão da cidade).
 */
import {
  WIRE_LEN,
  WIRE_VARINT,
  WireReader,
  WireWriter,
  asciiText,
  crc8,
  decodeBase64Url,
  encodeBase64Url,
} from '@gev/share/wire.js';

export const VERSAO_LINK = 1;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export interface Visao {
  lat: number;
  lon: number;
  /** metros acima do elipsoide */
  alt: number;
  /** graus, 0–360 */
  heading: number;
  /** graus, −90 (olhando para baixo) a 0 */
  pitch: number;
  modo: '3d' | '2d';
  /** categorias DESLIGADAS (padrão: todas ligadas) */
  ocultas: string[];
  empresa: string | null;
}

const CAMPO = {
  lat: 1,
  lon: 2,
  alt: 3,
  heading: 4,
  pitch: 5,
  modo: 6,
  ocultas: 7,
  empresa: 8,
} as const;

const limitar = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function codificarVisao(v: Visao): string {
  const w = new WireWriter()
    .sintField(CAMPO.lat, Math.round(limitar(v.lat, -90, 90) * 1e5))
    .sintField(CAMPO.lon, Math.round(limitar(v.lon, -180, 180) * 1e5))
    .uintField(CAMPO.alt, Math.round(limitar(v.alt, 10, 2e7)))
    .uintField(CAMPO.heading, Math.round((((v.heading % 360) + 360) % 360) * 10))
    .sintField(CAMPO.pitch, Math.round(limitar(v.pitch, -90, 0) * 10))
    .uintField(CAMPO.modo, v.modo === '2d' ? 1 : 0);
  const ocultas = v.ocultas.filter((s) => SLUG.test(s));
  if (ocultas.length) w.textField(CAMPO.ocultas, ocultas.join(','));
  if (v.empresa && SLUG.test(v.empresa)) w.textField(CAMPO.empresa, v.empresa);
  const corpo = w.finish();
  const bytes = new Uint8Array(corpo.length + 2);
  bytes[0] = VERSAO_LINK;
  bytes.set(corpo, 1);
  bytes[bytes.length - 1] = crc8(bytes.subarray(0, bytes.length - 1));
  return encodeBase64Url(bytes);
}

export function decodificarVisao(codigo: string): Visao | null {
  try {
    if (!/^[A-Za-z0-9_-]{4,400}$/.test(codigo)) return null;
    const bytes = decodeBase64Url(codigo);
    if (bytes.length < 3 || bytes[0] !== VERSAO_LINK) return null;
    if (crc8(bytes.subarray(0, bytes.length - 1)) !== bytes[bytes.length - 1]) return null;
    const r = new WireReader(bytes, 1, bytes.length - 1);
    const v: Partial<Visao> = { ocultas: [], empresa: null, modo: '3d' };
    while (!r.done) {
      const { field, wireType } = r.tag();
      const esperaTexto = field === CAMPO.ocultas || field === CAMPO.empresa;
      const conhecido = Object.values(CAMPO).includes(field as (typeof CAMPO)[keyof typeof CAMPO]);
      if (!conhecido) {
        r.skip(wireType);
        continue;
      }
      if (wireType !== (esperaTexto ? WIRE_LEN : WIRE_VARINT)) return null;
      if (field === CAMPO.lat) v.lat = r.svarint() / 1e5;
      else if (field === CAMPO.lon) v.lon = r.svarint() / 1e5;
      else if (field === CAMPO.alt) v.alt = r.varint();
      else if (field === CAMPO.heading) v.heading = r.varint() / 10;
      else if (field === CAMPO.pitch) v.pitch = r.svarint() / 10;
      else if (field === CAMPO.modo) v.modo = r.varint() === 1 ? '2d' : '3d';
      else if (field === CAMPO.ocultas)
        v.ocultas = asciiText(r.lengthDelimited().rest())
          .split(',')
          .filter((s) => SLUG.test(s));
      else if (field === CAMPO.empresa) {
        const slug = asciiText(r.lengthDelimited().rest());
        v.empresa = SLUG.test(slug) ? slug : null;
      }
    }
    const { lat, lon, alt, heading, pitch } = v;
    if (lat === undefined || lon === undefined || alt === undefined) return null;
    if (heading === undefined || pitch === undefined) return null;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || alt < 10 || alt > 2e7) return null;
    if (heading < 0 || heading >= 360 || pitch < -90 || pitch > 0) return null;
    return v as Visao;
  } catch {
    return null;
  }
}
