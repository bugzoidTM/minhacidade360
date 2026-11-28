import type { MetadataRoute } from 'next';

/** Fase 0: nada é público. A F1 libera só os perfis publicáveis, de forma deliberada e testada. */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: '*', disallow: '/' }] };
}
