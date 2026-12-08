import { BRAND } from '../config/brand';

export default function Header({ wide }: { wide?: boolean }) {
  return (
    <header className="bg-white border-b-2 border-gold-500 sticky top-0 z-10">
      <div className={`mx-auto px-4 py-3 flex items-center justify-between ${wide ? 'max-w-3xl lg:max-w-5xl xl:max-w-6xl' : 'max-w-md md:max-w-2xl lg:max-w-3xl'}`}>
        <a href="/" className="flex items-center gap-3">
          <span className="relative w-10 h-10 shrink-0">
            <span className="w-10 h-10 rounded-full bg-brand-700 text-cream ring-2 ring-gold-500 flex items-center justify-center font-display font-bold text-lg">
              {BRAND.initials}
            </span>
            {/* Gorro de Papai Noel — tema de Natal, temporário (tirar após o Natal) */}
            <svg
              aria-hidden="true"
              viewBox="0 0 40 32"
              className="absolute -top-2.5 -right-2 w-7 h-7 rotate-[18deg] drop-shadow-sm"
            >
              <path
                d="M4 24 Q14 4 34 8 Q30 16 26 20 Q18 16 4 24 Z"
                fill="#c0392b"
              />
              <circle cx="34" cy="8" r="4.5" fill="#fff" />
              <rect x="2" y="21" width="26" height="7" rx="3.5" fill="#fff" />
            </svg>
          </span>
          <span className="leading-tight">
            <span className="block font-display font-semibold text-lg text-ink">
              {BRAND.name}
            </span>
            <span className="block text-xs text-stone-500">
              {BRAND.tagline}
            </span>
          </span>
        </a>
        <a
          href={BRAND.whatsappUrl}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1.5 text-xs font-semibold text-brand-700 bg-brand-50 border border-brand-200 rounded-full px-3 py-1.5"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="currentColor">
            <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5.1-1.3A10 10 0 1 0 12 2Zm0 2a8 8 0 1 1-4.1 14.9l-.3-.2-3 .8.8-2.9-.2-.3A8 8 0 0 1 12 4Zm-3.4 4.6c-.2 0-.5.1-.7.3-.2.3-.9.9-.9 2.1s.9 2.5 1.1 2.6c.1.2 1.9 2.9 4.6 4 .6.3 1.1.4 1.5.6.6.2 1.2.2 1.6.1.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.6-.3l-2.2-1.1c-.3-.1-.5-.1-.7.1l-.9 1.1c-.2.2-.3.2-.6.1a7.6 7.6 0 0 1-2.2-1.4 8.2 8.2 0 0 1-1.5-1.9c-.2-.3 0-.4.1-.6l.5-.6c.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-1-2.4c-.2-.6-.5-.6-.8-.6Z" />
          </svg>
          WhatsApp
        </a>
      </div>
    </header>
  );
}
