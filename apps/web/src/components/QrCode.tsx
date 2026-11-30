'use client';
/**
 * QR code desenhado no próprio navegador (biblioteca `qrcode-generator`, MIT, sem dependências; nada sai do aparelho).
 * Usado no "Divulgue seu perfil" (F1-08) e no cadastro do 2º fator. SVG feito em React a partir da matriz — sem HTML
 * injetado.
 */
import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

const MARGIN = 4; // "zona quieta" exigida pelos leitores

function matrix(text: string): boolean[][] {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
}

function pathOf(m: boolean[][]): string {
  let d = '';
  m.forEach((row, r) =>
    row.forEach((dark, c) => {
      if (dark) d += `M${c + MARGIN} ${r + MARGIN}h1v1h-1z`;
    }),
  );
  return d;
}

/** SVG completo (para baixar como arquivo). */
export function qrSvg(text: string, px = 512): string {
  const m = matrix(text);
  const side = m.length + 2 * MARGIN;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" width="${px}" height="${px}" shape-rendering="crispEdges"><rect width="${side}" height="${side}" fill="#ffffff"/><path d="${pathOf(m)}" fill="#000000"/></svg>`;
}

export function QrCode({
  text,
  label,
  size = 192,
}: {
  text: string;
  label: string;
  size?: number;
}) {
  const { side, d } = useMemo(() => {
    const m = matrix(text);
    return { side: m.length + 2 * MARGIN, d: pathOf(m) };
  }, [text]);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${side} ${side}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className="qr-code"
    >
      <rect width={side} height={side} fill="#ffffff" />
      <path d={d} fill="#000000" />
    </svg>
  );
}
