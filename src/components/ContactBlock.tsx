// Bloco de contato no fim da página: pílulas grandes com ícone.
// O botão de Localização só aparece quando brand.mapsUrl está preenchido.
import { BRAND } from '../config/brand';

export default function ContactBlock() {
  return (
    <section className="max-w-md md:max-w-2xl lg:max-w-3xl mx-auto px-4 pb-10">
      <h2 className="font-display text-lg font-semibold text-ink text-center">
        Fale com o estúdio
      </h2>
      <div className="flex flex-col md:flex-row gap-2.5 mt-4">
        <a
          href={BRAND.whatsappUrl}
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-center gap-2 w-full md:w-auto md:flex-1 bg-brand-700 text-cream font-semibold rounded-full py-3.5"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor">
            <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5.1-1.3A10 10 0 1 0 12 2Zm0 2a8 8 0 1 1-4.1 14.9l-.3-.2-3 .8.8-2.9-.2-.3A8 8 0 0 1 12 4Zm-3.4 4.6c-.2 0-.5.1-.7.3-.2.3-.9.9-.9 2.1s.9 2.5 1.1 2.6c.1.2 1.9 2.9 4.6 4 .6.3 1.1.4 1.5.6.6.2 1.2.2 1.6.1.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.6-.3l-2.2-1.1c-.3-.1-.5-.1-.7.1l-.9 1.1c-.2.2-.3.2-.6.1a7.6 7.6 0 0 1-2.2-1.4 8.2 8.2 0 0 1-1.5-1.9c-.2-.3 0-.4.1-.6l.5-.6c.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-1-2.4c-.2-.6-.5-.6-.8-.6Z" />
          </svg>
          WhatsApp
        </a>
        {BRAND.mapsUrl && (
          <a
            href={BRAND.mapsUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-center gap-2 w-full md:w-auto md:flex-1 bg-white border border-stone-300 text-ink font-semibold rounded-full py-3.5"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="w-5 h-5 text-brand-700" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M12 21s-7-5.5-7-11a7 7 0 1 1 14 0c0 5.5-7 11-7 11Z" />
              <circle cx="12" cy="10" r="2.5" />
            </svg>
            Localização
          </a>
        )}
        <a
          href={BRAND.instagramUrl}
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-center gap-2 w-full md:w-auto md:flex-1 bg-white border border-stone-300 text-ink font-semibold rounded-full py-3.5"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="w-5 h-5 text-brand-700" fill="none" stroke="currentColor" strokeWidth="1.8">
            <rect x="3" y="3" width="18" height="18" rx="5" />
            <circle cx="12" cy="12" r="4" />
            <circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" />
          </svg>
          Instagram
        </a>
      </div>
    </section>
  );
}
