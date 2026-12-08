// Página pública da anamnese digital: /anamnese?token=<uuid>
// A cliente recebe o link (gerado no admin) e preenche o questionário
// antes do atendimento. Sem login — o token é a chave. Só pode enviar 1 vez.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Header from '../components/Header';
import { fetchAnamnese, submitAnamnese, type AnamneseForm } from '../lib/api';
import { formatDateLong } from '../lib/format';

export default function AnamnesePage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [form, setForm] = useState<AnamneseForm | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [signature, setSignature] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      setError('Link de anamnese inválido.');
      return;
    }
    fetchAnamnese(token)
      .then((data) => {
        setForm(data);
        if (data.answers) setAnswers(data.answers);
        if (data.signature_name) setSignature(data.signature_name);
      })
      .catch((err: any) => setError(err?.message || 'Não foi possível abrir a anamnese'))
      .finally(() => setLoading(false));
  }, [token]);

  function setAnswer(id: string, value: string) {
    setAnswers((prev) => ({ ...prev, [id]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setError('');
    if (!signature.trim()) {
      setError('Informe seu nome completo (assinatura)');
      return;
    }
    for (const q of form.template.questions) {
      if (q.required && !(answers[q.id] || '').trim()) {
        setError(`Responda: ${q.label}`);
        return;
      }
    }
    setSending(true);
    try {
      await submitAnamnese(token, answers, signature.trim());
      setSent(true);
    } catch (err: any) {
      setError(err?.message || 'Erro ao enviar a anamnese');
    } finally {
      setSending(false);
    }
  }

  const booking = form?.booking;

  return (
    <div className="min-h-screen bg-cream text-ink">
      <Header />
      <main className="mx-auto max-w-md md:max-w-xl lg:max-w-2xl px-4 pb-16">
        <h1 className="text-xl font-bold text-stone-900 mt-4 mb-1">Anamnese</h1>
        <p className="text-sm text-stone-500 mb-4">
          Preencha antes do seu atendimento — leva menos de 2 minutos.
        </p>

        {loading && <p className="text-sm text-stone-500">Carregando...</p>}

        {!loading && error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 text-sm">
            {error}
          </div>
        )}

        {!loading && form && sent && (
          <div className="bg-green-50 border border-green-200 rounded-2xl p-5 text-center">
            <p className="text-2xl mb-2">✓</p>
            <p className="font-semibold text-stone-900">Anamnese enviada!</p>
            <p className="text-sm text-stone-600 mt-1">
              Obrigada, {booking?.customer_name}. Suas respostas foram registradas.
              Te esperamos no dia {booking && formatDateLong(booking.booking_date)} às{' '}
              {booking?.start_time.slice(0, 5)}.
            </p>
          </div>
        )}

        {!loading && form && !sent && form.submitted && (
          <div className="bg-white border border-stone-200 rounded-2xl p-5">
            <p className="font-semibold text-stone-900">Anamnese já enviada</p>
            <p className="text-sm text-stone-600 mt-1">
              {booking?.customer_name}, sua anamnese para {booking?.service_name} no dia{' '}
              {booking && formatDateLong(booking.booking_date)} já foi registrada.
              Se precisar corrigir algo, fale com o estúdio pelo WhatsApp.
            </p>
          </div>
        )}

        {!loading && form && !sent && !form.submitted && booking && (
          <form onSubmit={handleSubmit}>
            <div className="bg-white rounded-2xl border border-stone-200 p-4 mb-4 text-sm">
              <p className="font-semibold text-stone-900">{booking.customer_name}</p>
              <p className="text-stone-500">
                {booking.service_name}
                {booking.professional_name ? ` • ${booking.professional_name}` : ''} •{' '}
                {formatDateLong(booking.booking_date)} às {booking.start_time.slice(0, 5)}
              </p>
            </div>

            <h2 className="font-semibold text-stone-900 mb-3">{form.template.name}</h2>

            {form.template.questions.map((q) => (
              <div key={q.id} className="bg-white rounded-2xl border border-stone-200 p-4 mb-3">
                <label className="block text-sm font-semibold text-stone-700 mb-2">
                  {q.label}
                  {q.required && <span className="text-red-600"> *</span>}
                </label>
                {q.type === 'text' && (
                  <input
                    value={answers[q.id] || ''}
                    onChange={(e) => setAnswer(q.id, e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500"
                  />
                )}
                {q.type === 'textarea' && (
                  <textarea
                    value={answers[q.id] || ''}
                    onChange={(e) => setAnswer(q.id, e.target.value)}
                    rows={3}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500"
                  />
                )}
                {q.type === 'yes_no' && (
                  <div className="flex gap-2">
                    {['Sim', 'Não'].map((option) => (
                      <button
                        key={option}
                        type="button"
                        onClick={() => setAnswer(q.id, option)}
                        className={`flex-1 rounded-full py-2.5 font-semibold text-sm ${
                          answers[q.id] === option
                            ? 'bg-brand-600 text-white'
                            : 'bg-white border border-stone-300 text-stone-700'
                        }`}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                )}
                {q.type === 'options' && (
                  <div className="flex flex-col gap-2">
                    {(q.options || []).map((option) => (
                      <button
                        key={option}
                        type="button"
                        onClick={() => setAnswer(q.id, option)}
                        className={`rounded-full py-2.5 px-4 font-semibold text-sm text-left ${
                          answers[q.id] === option
                            ? 'bg-brand-600 text-white'
                            : 'bg-white border border-stone-300 text-stone-700'
                        }`}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            <div className="bg-white rounded-2xl border border-stone-200 p-4 mb-4">
              <label className="block text-sm font-semibold text-stone-700 mb-1">
                Assinatura — nome completo <span className="text-red-600">*</span>
              </label>
              <p className="text-xs text-stone-500 mb-2">
                Ao assinar, você confirma que as informações acima são verdadeiras.
              </p>
              <input
                value={signature}
                onChange={(e) => setSignature(e.target.value)}
                placeholder="Seu nome completo"
                className="w-full rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-brand-500"
              />
            </div>

            {error && (
              <p className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 text-sm mb-3">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={sending}
              className="w-full bg-brand-600 text-white font-semibold rounded-full py-3 disabled:opacity-50"
            >
              {sending ? 'Enviando...' : 'Enviar anamnese'}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
