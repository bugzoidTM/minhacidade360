'use client';
/**
 * "Divulgue seu perfil" (F1-08): o link público e um QR code para o balcão, o cartão ou as redes. Gerado no navegador;
 * baixa como SVG (imprime nítido em qualquer tamanho).
 */
import { Button } from '@mc360/ui';
import { useEffect, useState } from 'react';
import { QrCode, qrSvg } from './QrCode';

export function SharePanel({ city, slug, name }: { city: string; slug: string; name: string }) {
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => setUrl(`${window.location.origin}/${city}/empresas/${slug}`), [city, slug]);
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
    a.download = `qr-${slug}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  return (
    <section className="panel mc-stack" aria-labelledby="divulgue">
      <h2 id="divulgue">Divulgue seu perfil</h2>
      <p>
        Coloque o link no WhatsApp, no Instagram e no cartão. O QR code abre o perfil direto da
        câmera do celular: imprima e deixe no balcão.
      </p>
      <p className="mc-cluster">
        <a href={url}>{url}</a>
        <Button variant="secondary" onClick={() => void copy()}>
          {copied ? 'Link copiado' : 'Copiar link'}
        </Button>
      </p>
      <div className="mc-cluster">
        <QrCode text={url} label={`QR code do perfil de ${name} no MinhaCidade360`} size={176} />
        <div>
          <Button variant="secondary" onClick={download}>
            Baixar QR code (SVG)
          </Button>
        </div>
      </div>
      <p role="status" className="mc-sr-only">
        {copied ? 'Link copiado.' : ''}
      </p>
    </section>
  );
}
