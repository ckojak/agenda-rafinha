import Header from '../components/Header';
import ContactBlock from '../components/ContactBlock';
import { BRAND } from '../config/brand';
import { PRIVACY_TEXT } from '../config/privacy';

export default function PrivacyPage() {
  return (
    <div className="min-h-screen">
      <Header />
      <main className="max-w-md md:max-w-2xl lg:max-w-3xl mx-auto px-4 py-6 pb-10">
        <h1 className="font-display text-2xl font-semibold text-ink">
          Política de privacidade
        </h1>
        <p className="text-sm text-stone-600 mt-1">{BRAND.name}</p>
        <div className="bg-white rounded-2xl border border-stone-200 p-5 mt-4 text-sm text-stone-700 space-y-3 leading-relaxed">
          {PRIVACY_TEXT.split('\n\n').map((para, i) => (
            <p key={i}>{para}</p>
          ))}
        </div>
        <a
          href="/"
          className="inline-block mt-5 text-sm font-semibold text-brand-700"
        >
          ← Voltar para o agendamento
        </a>
      </main>
      <ContactBlock />
    </div>
  );
}
