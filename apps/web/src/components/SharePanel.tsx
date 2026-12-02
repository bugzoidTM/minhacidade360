'use client';
/**
 * "Divulgue seu perfil" (F1-08) e "Divulgar a cidade" (F1C-02): o link público e um QR code para o balcão, o cartão,
 * o cartaz ou as redes. Gerado no navegador; baixa como SVG (imprime nítido em qualquer tamanho). Com o Explorer 3D
 * ligado na cidade, ganha o mesmo par (link + QR) para a vista 3D da empresa ou da cidade.
 */
import { Button } from '@mc360/ui';
import { useEffect, useState } from 'react';
import { QrCode, qrSvg } from './QrCode';

/** Um link absoluto (montado a partir do caminho, na origem atual) com "copiar", QR e "baixar QR". */
function ShareLink({
  path,
  qrLabel,
  copyLabel,
  downloadLabel,
  fileName,
}: {
  path: string;
  qrLabel: string;
  copyLabel: string;
  downloadLabel: string;
  fileName: string;
}) {
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => setUrl(`${window.location.origin}${path}`), [path]);
  if (!url) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 4000);
    } catch {
      setCopied(false);
    }
  }
  function download() {
    const blob = new Blob([qrSvg(url)], { type: 'image/svg+xml' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  return (
    <>
      <p className="mc-cluster">
        <a href={url}>{url}</a>
        <Button variant="secondary" onClick={() => void copy()}>
          {copied ? 'Link copiado' : copyLabel}
        </Button>
      </p>
      <div className="mc-cluster">
        <QrCode text={url} label={qrLabel} size={176} />
        <div>
          <Button variant="secondary" onClick={download}>
            {downloadLabel}
          </Button>
        </div>
      </div>
      <p role="status" className="mc-sr-only">
        {copied ? 'Link copiado.' : ''}
      </p>
    </>
  );
}

export function SharePanel({
  city,
  slug,
  name,
  explorer = null,
}: {
  city: string;
  slug: string;
  name: string;
  /** Caminho da empresa no Explorer 3D (`/explorar/{cidade}?e={slug}`), quando ligado na cidade. */
  explorer?: string | null;
}) {
  return (
    <section className="panel mc-stack" aria-labelledby="divulgue">
      <h2 id="divulgue">Divulgue seu perfil</h2>
      <p>
        Coloque o link no WhatsApp, no Instagram e no cartão. O QR code abre o perfil direto da
        câmera do celular: imprima e deixe no balcão.
      </p>
      <ShareLink
        path={`/${city}/empresas/${slug}`}
        qrLabel={`QR code do perfil de ${name} no MinhaCidade360`}
        copyLabel="Copiar link"
        downloadLabel="Baixar QR code (SVG)"
        fileName={`qr-${slug}.svg`}
      />
      {explorer && (
        <>
          <h3>Sua empresa no Explorer 3D</h3>
          <p>
            O mesmo endereço, visto na cidade em 3D: o link abre o Explorer já voando até a sua
            empresa. Em celular mais simples, ele abre a versão leve (lista e mapa).
          </p>
          <ShareLink
            path={explorer}
            qrLabel={`QR code de ${name} no Explorer 3D`}
            copyLabel="Copiar link do Explorer 3D"
            downloadLabel="Baixar QR code do Explorer 3D (SVG)"
            fileName={`qr-${slug}-explorer-3d.svg`}
          />
        </>
      )}
    </section>
  );
}

/**
 * "Divulgar a cidade" (moderação): link e QR do guia da cidade e, com o Explorer ligado, do Explorer 3D — para o
 * cartaz, o kit do comerciante e o beta fechado. Antes de a cidade abrir, os links mostram "cidade não encontrada".
 */
export function CityShare({
  city,
  cityName,
  explorer = null,
}: {
  city: string;
  cityName?: string;
  explorer?: string | null;
}) {
  const nome = cityName ?? city;
  return (
    <section className="mc-stack" aria-labelledby="divulgar-cidade">
      <h2 id="divulgar-cidade">Divulgar a cidade</h2>
      <p className="mc-muted">
        Para o cartaz, o kit do comerciante e o convite do beta. Enquanto a cidade estiver em
        preparação, quem abrir estes links vê “cidade não encontrada”: imprima, mas só distribua
        depois de abrir.
      </p>
      <h3>Guia da cidade</h3>
      <ShareLink
        path={`/${city}`}
        qrLabel={`QR code do guia de ${nome}`}
        copyLabel="Copiar link do guia"
        downloadLabel="Baixar QR code do guia (SVG)"
        fileName={`qr-guia-${city}.svg`}
      />
      {explorer && (
        <>
          <h3>Explorer 3D</h3>
          <ShareLink
            path={explorer}
            qrLabel={`QR code do Explorer 3D de ${nome}`}
            copyLabel="Copiar link do Explorer 3D"
            downloadLabel="Baixar QR code do Explorer 3D (SVG)"
            fileName={`qr-explorer-${city}.svg`}
          />
        </>
      )}
    </section>
  );
}
