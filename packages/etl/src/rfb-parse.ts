/**
 * Leitura em STREAMING de arquivos no formato da Receita. Nada é carregado inteiro em memória:
 * as entradas são fluxos de bytes (arquivo, `tar -xOf arquivo.zip`, etc.) decodificados e
 * parseados linha a linha. Também calcula SHA-256 e contagem de bytes/linhas de cada entrada
 * para a proveniência (checksum por fonte, PRD 4.2 passo 1).
 */
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { parse } from 'csv-parse';
import iconv from 'iconv-lite';

export type ByteSource = () => Readable | AsyncIterable<Uint8Array>;

export interface InputStats {
  name: string;
  sha256: string;
  bytes: number;
  rows: number;
}

export interface ParseOptions {
  /** Codificação do arquivo. Padrão latin1 (ISO-8859-1), a confirmar na 1ª amostra real. */
  encoding?: 'latin1' | 'utf8';
  delimiter?: string;
}

export interface ParsedRows {
  rows: AsyncGenerator<string[], void, void>;
  /** Disponível somente depois de consumir `rows` por completo. */
  stats: () => InputStats;
}

export function parseRfbCsv(
  name: string,
  source: ByteSource,
  options: ParseOptions = {},
): ParsedRows {
  const hash = createHash('sha256');
  let bytes = 0;
  let rows = 0;

  async function* bytesOf(): AsyncGenerator<Buffer> {
    for await (const chunk of source() as AsyncIterable<Uint8Array>) {
      const buffer = Buffer.from(chunk);
      hash.update(buffer);
      bytes += buffer.length;
      yield buffer;
    }
  }

  async function* generate(): AsyncGenerator<string[], void, void> {
    const decoded = Readable.from(bytesOf()).pipe(iconv.decodeStream(options.encoding ?? 'latin1'));
    const parser = decoded.pipe(
      parse({
        delimiter: options.delimiter ?? ';',
        quote: '"',
        relax_quotes: true,
        relax_column_count: true, // linha malformada vira registro de quarentena, não derruba a carga
        skip_empty_lines: true,
        trim: false,
      }),
    );
    for await (const row of parser as AsyncIterable<string[]>) {
      rows += 1;
      yield row;
    }
  }

  return {
    rows: generate(),
    stats: () => ({ name, sha256: hash.digest('hex'), bytes, rows }),
  };
}

/** Fonte a partir de um Buffer/string em memória (testes e fixtures). */
export function bufferSource(data: Buffer): ByteSource {
  return () => Readable.from([data]);
}
