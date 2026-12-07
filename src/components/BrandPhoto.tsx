// Foto/logo redonda do topo — tenta public/brand/logo.png, depois
// public/brand/perfil.jpg; se nenhuma existir, mostra o monograma.
// Nunca quebra a página por falta de imagem.
import { useState } from 'react';
import { BRAND } from '../config/brand';

const SOURCES = ['/brand/logo.png', '/brand/perfil.jpg'];

export default function BrandPhoto({ className }: { className?: string }) {
  const [srcIndex, setSrcIndex] = useState(0);
  const src = SOURCES[srcIndex];

  if (!src) {
    return (
      <span
        className={`rounded-full bg-brand-700 text-cream ring-2 ring-gold-500 flex items-center justify-center font-display font-bold ${
          className ?? 'w-20 h-20 text-3xl'
        }`}
      >
        {BRAND.initials}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={BRAND.name}
      onError={() => setSrcIndex((i) => i + 1)}
      className={`rounded-full object-cover ring-2 ring-gold-500 bg-brand-700 ${
        className ?? 'w-20 h-20'
      }`}
    />
  );
}
