import { STUDIO_WHATSAPP_URL } from '../lib/api';

export default function Header() {
  return (
    <header className="bg-white border-b border-brand-100 sticky top-0 z-10">
      <div className="max-w-md mx-auto px-4 py-3 flex items-center justify-between">
        <a href="/" className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-full bg-brand-500 text-white flex items-center justify-center font-display font-bold text-lg">
            R
          </span>
          <span className="leading-tight">
            <span className="block font-display font-semibold text-lg text-stone-900">
              Lash Rhafinha Morais
            </span>
            <span className="block text-xs text-stone-500">
              Extensão de cílios • Jardim Primavera, Duque de Caxias
            </span>
          </span>
        </a>
        <a
          href={STUDIO_WHATSAPP_URL}
          target="_blank"
          rel="noreferrer"
          className="text-xs font-semibold text-brand-700 bg-brand-50 border border-brand-200 rounded-full px-3 py-1.5"
        >
          WhatsApp
        </a>
      </div>
    </header>
  );
}
