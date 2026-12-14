import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import Header from '../components/Header';
import {
  adminLogin,
  adminLogout,
  checkSession,
  fetchAdminBusinessHours,
  fetchAllProfessionals,
  fetchAllServices,
  fetchBookingsForDate,
  fetchBookingsForMonth,
  fetchBookingsForRange,
  getDaySlots,
  fetchMpConnection,
  fetchAnamneseBookings,
  fetchAnamneseResponses,
  fetchAnamneseTemplates,
  fetchBlockedClients,
  fetchCashClosures,
  fetchCashMovements,
  fetchClients,
  fetchCommissions,
  fetchFinanceSummary,
  fetchLostClients,
  fetchNoShowClients,
  fetchRecurrences,
  fetchRecurrenceOccurrences,
  deleteAnamneseTemplate,
  deleteCashMovement,
  fetchPackageModels,
  fetchPackagePurchases,
  fetchReminders,
  fetchServiceStockUsage,
  fetchStockMovements,
  fetchStockProducts,
  blockClient,
  deleteServiceStockUsage,
  generateAnamneseLink,
  cancelRecurrence,
  createAdminBooking,
  createClient,
  createRecurrence,
  importClients,
  markPayout,
  markReminderSent,
  saveAnamneseTemplate,
  saveBusinessHours,
  saveCashClosure,
  saveCashMovement,
  savePackageModel,
  saveProfessional,
  saveService,
  saveServiceStockUsage,
  saveStockMovement,
  saveStockProduct,
  sellPackage,
  setCommissionPaid,
  unblockClient,
  updateBooking,
  type AnamneseBooking,
  type AnamneseQuestion,
  type AnamneseResponse,
  type AnamneseTemplate,
  type BlockedClient,
  type BookingRow,
  type BusinessHour,
  type CashClosure,
  type CashMovement,
  type ClientRecord,
  type Commission,
  type DaySlot,
  type FinanceSummary,
  type LostClient,
  type MpConnection,
  type NoShowClient,
  type PackageModel,
  type PackagePurchase,
  type Professional,
  type Recurrence,
  type ReminderItem,
  type RemindersResponse,
  type Service,
  type ServiceStockUsage,
  type StockMovement,
  type StockProduct,
} from '../lib/api';
import { brl, formatDateLong, formatDateShort, formatDuration, maskPhone, MONTHS_SHORT, toISODate, WEEKDAYS_FULL } from '../lib/format';
import { clientsToCsv, parseClientsCsv, type ClientCsvInvalid, type ClientCsvRow } from '../lib/csv';
import { fillReminderTemplate, whatsappReminderUrl, REMINDER_TEMPLATES, type ReminderKind } from '../config/reminders';
import { POLICY_TEXT, POLICY_VERSION } from '../config/policy';
import { BRAND } from '../config/brand';

// Suporte da plataforma (menu "Outros" › Suporte no WhatsApp): número de
// atendimento do Carlos. Trocar aqui se mudar o canal de suporte.
const SUPPORT_WHATSAPP_URL = 'https://wa.me/5521979934676?text=Ol%C3%A1!%20Preciso%20de%20ajuda%20com%20a%20agenda.';
import { AUTOMATION_PREREQUISITES, PLANNED_AUTOMATIONS } from '../config/whatsapp-automation';
import { calcAmountNowCents, depositConfigOf } from '../config/deposit';

type Period = 'hoje' | 'semana' | 'mes' | 'mes_anterior' | 'personalizado';

// Navegação do admin — espelha o menu lateral da Agenda Ágil (mesma ordem,
// mesmos rótulos). O conteúdo de cada item reaproveita as seções que já
// existiam, só reorganizadas; as seções novas estão marcadas no mapa.
type NavId =
  | 'painel' | 'calendario' | 'agendamentos' | 'clientes' | 'entradas' | 'saidas'
  | 'anamneses' | 'servicos' | 'pacotes' | 'estoque' | 'profissionais' | 'relatorios'
  | 'horarios' | 'pagina' | 'politica' | 'whatsapp' | 'localizacoes' | 'configuracoes'
  | 'recomendacoes' | 'indique' | 'ajuda';

const NAV_MAIN: [NavId, string][] = [
  ['painel', 'Visão geral'],
  ['calendario', 'Agenda'],
  ['agendamentos', 'Agendamentos'],
  ['clientes', 'Clientes'],
  ['entradas', 'Entradas de caixa'],
  ['saidas', 'Saídas de caixa'],
  ['anamneses', 'Anamneses'],
  ['servicos', 'Serviços'],
  ['pacotes', 'Pacotes'],
  ['estoque', 'Estoque'],
  ['profissionais', 'Equipe'],
  ['relatorios', 'Relatórios'],
  ['horarios', 'Horários de atendimento'],
  ['pagina', 'Página do salão'],
  ['politica', 'Política da empresa'],
  ['whatsapp', 'Conexão WhatsApp'],
  ['localizacoes', 'Localizações'],
  ['configuracoes', 'Configurações'],
];
const NAV_OUTROS: [NavId, string][] = [
  ['recomendacoes', 'Recomendações'],
  ['indique', 'Indique e ganhe'],
  ['ajuda', 'Ajuda'],
];

// Subtítulo de orientação de cada seção (como a Agenda Ágil faz: título +
// uma linha dizendo o que fazer ali). Exibido sob o título da seção.
const NAV_SUBTITLES: Record<NavId, string> = {
  painel: 'O mês num relance: faturamento, atendimentos e os próximos horários.',
  calendario: 'Veja o dia, a semana ou o mês — toque num agendamento para abrir o detalhe.',
  agendamentos: 'Todos os agendamentos do período, com o status do pagamento e da presença.',
  clientes: 'Cadastre, edite e acompanhe quem agenda com você.',
  entradas: 'Todo o dinheiro que entrou: sinais, pagamentos e fechamento de caixa.',
  saidas: 'Despesas do estúdio: registre e classifique cada saída.',
  anamneses: 'Modelos de anamnese e as últimas preenchidas pelas clientes.',
  servicos: 'Preço, duração e sinal de cada serviço — o que muda aqui muda no site.',
  pacotes: 'Pacotes de sessões vendidos e modelos para vender.',
  estoque: 'Produtos, entradas e saídas do estoque do estúdio.',
  profissionais: 'Quem atende, comissões e a localização do estúdio.',
  relatorios: 'O financeiro do ano, mês a mês: entradas, saídas e resultado.',
  horarios: 'Dias e horários de atendimento — geral, por profissional e por serviço.',
  pagina: 'O link público de agendamento e o QR Code para divulgar.',
  politica: 'As regras do estúdio que a cliente vê ao agendar.',
  whatsapp: 'Conexão com o WhatsApp e lembretes automáticos para as clientes.',
  localizacoes: 'Onde fica o estúdio — o endereço que aparece no site e no mapa.',
  configuracoes: 'Regras da agenda, dados do estúdio, pagamentos e mensagens.',
  recomendacoes: 'Passos para deixar o painel completo.',
  indique: 'Indique o Sua Agenda e ganhe desconto na mensalidade.',
  ajuda: 'Dúvidas frequentes e contato com o suporte.',
};

const STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  pending: { label: 'Aguardando sinal', cls: 'bg-amber-100 text-amber-800' },
  confirmed: { label: 'Confirmado', cls: 'bg-green-100 text-green-800' },
  completed: { label: 'Concluído', cls: 'bg-emerald-100 text-emerald-800' },
  cancelled: { label: 'Cancelado', cls: 'bg-red-100 text-red-700' },
  expired: { label: 'Expirado', cls: 'bg-stone-200 text-stone-600' },
  no_show: { label: 'Não compareceu', cls: 'bg-stone-200 text-stone-600' },
};

/** Preço do serviço no momento do agendamento. Vem do banco quando
 *  disponível; o fallback (sinal × 2) só vale para o modelo antigo, em que
 *  o sinal era sempre 50% — com pagamento integral, o sinal JÁ é o preço. */
const priceOf = (b: BookingRow) => b.service_price_cents ?? b.deposit_amount_cents * 2;

const isoOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** 'YYYY-MM-DD' (ou timestamp ISO) -> 'DD/MM/YYYY'. O banco devolve colunas
 *  `date` como timestamp ('1990-02-06T00:00:00.000Z'); sem o slice, o
 *  'T00:00:00.000Z' ia parar no meio da data exibida. */
const brDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

/** Limites do período (datas locais, America/Sao_Paulo no navegador). */
function periodBounds(period: Period, customFrom: string, customTo: string): [string, string] {
  const now = new Date();
  if (period === 'hoje') return [isoOf(now), isoOf(now)];
  if (period === 'semana') {
    const dow = (now.getDay() + 6) % 7; // segunda = 0
    const mon = new Date(now);
    mon.setDate(now.getDate() - dow);
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    return [isoOf(mon), isoOf(sun)];
  }
  if (period === 'mes_anterior') {
    const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const last = new Date(now.getFullYear(), now.getMonth(), 0);
    return [isoOf(first), isoOf(last)];
  }
  if (period === 'personalizado' && /^\d{4}-\d{2}-\d{2}$/.test(customFrom) && /^\d{4}-\d{2}-\d{2}$/.test(customTo)) {
    return customFrom <= customTo ? [customFrom, customTo] : [customTo, customFrom];
  }
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return [isoOf(first), isoOf(last)];
}

/** Janela grande por cima da página (modal): o formulário de edição abre já
    no topo, sem exigir rolagem até o fim da lista. Fecha no ✕, no Cancelar
    ou tocando fora da janela, e com a tecla Esc. Trava a rolagem da página
    enquanto está aberto. */
function AdminModal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="bg-white rounded-2xl w-full max-w-2xl my-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 pt-4">
          <h3 className="font-semibold text-stone-900 text-lg">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="w-9 h-9 shrink-0 rounded-full text-stone-500 hover:bg-stone-100 font-bold text-lg leading-none"
          >
            ✕
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

/** Abas no topo do conteúdo de cada seção, como na Agenda Ágil. */
function SubTabs({
  items,
  value,
  onChange,
}: {
  items: [string, string][];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex gap-2 mb-4 overflow-x-auto pb-1 pr-2">
      {items.map(([key, label]) => (
        <button
          key={key}
          onClick={() => onChange(key)}
          className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap ${
            value === key ? 'bg-stone-900 text-white border border-stone-900' : 'bg-white border border-stone-200 text-stone-700'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Iniciais para avatar/monograma (duas primeiras palavras). */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/** Variação % do valor atual contra o anterior (null quando não há base). */
function pctOf(cur: number, prev: number): number | null {
  if (!prev || prev <= 0) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

/** Itens do menu lateral que têm subpáginas (seta "›" na Agenda Ágil). */
const SUBMENU_KEYS = new Set<NavId>([
  'calendario', 'agendamentos', 'clientes', 'entradas', 'saidas', 'anamneses',
  'servicos', 'pacotes', 'estoque', 'profissionais', 'relatorios', 'localizacoes',
  'configuracoes',
]);

/** Horas da grade do calendário diário (08:00–21:00). */
const CAL_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];

/** Ícones de contorno do menu lateral (traço fino, cor herdada). */
function NavIcon({ name }: { name: NavId }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (name) {
    case 'painel':
      return (<svg {...common}><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>);
    case 'calendario':
      return (<svg {...common}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>);
    case 'agendamentos':
      return (<svg {...common}><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></svg>);
    case 'clientes':
      return (<svg {...common}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5" /><circle cx="17" cy="9" r="2.5" /><path d="M16 14.6c2.6.3 4.7 1.9 5.5 4.4" /></svg>);
    case 'entradas':
      return (<svg {...common}><path d="M12 3v12M7 10l5 5 5-5M4 21h16" /></svg>);
    case 'saidas':
      return (<svg {...common}><path d="M12 21V9M7 14l5-5 5 5M4 3h16" /></svg>);
    case 'anamneses':
      return (<svg {...common}><path d="M6 2h9l5 5v15H6z" /><path d="M14 2v6h6M9 13h6M9 17h6" /></svg>);
    case 'servicos':
      return (<svg {...common}><path d="M12 2l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 7.7l5.4-.8z" /></svg>);
    case 'pacotes':
      return (<svg {...common}><path d="M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8" /></svg>);
    case 'estoque':
      return (<svg {...common}><rect x="3" y="4" width="18" height="5" rx="1" /><rect x="3" y="11" width="18" height="5" rx="1" /><path d="M7 18.5h10" /></svg>);
    case 'profissionais':
      return (<svg {...common}><circle cx="12" cy="8" r="4" /><path d="M4 21c.9-3.8 4-6 8-6s7.1 2.2 8 6" /></svg>);
    case 'relatorios':
      return (<svg {...common}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>);
    case 'horarios':
      return (<svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></svg>);
    case 'pagina':
      return (<svg {...common}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3.5 3 14 0 18M12 3c-3 3.5-3 14 0 18" /></svg>);
    case 'politica':
      return (<svg {...common}><path d="M12 2l8 3v6c0 5-3.5 9.3-8 11-4.5-1.7-8-6-8-11V5z" /><path d="M8.5 12l2.5 2.5 4.5-4.5" /></svg>);
    case 'whatsapp':
      return (<svg {...common}><path d="M21 12a9 9 0 01-13.2 8L3 21l1.1-4.6A9 9 0 1121 12z" /></svg>);
    case 'localizacoes':
      return (<svg {...common}><path d="M12 21s-7-6.1-7-11a7 7 0 0114 0c0 4.9-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>);
    case 'configuracoes':
      return (<svg {...common}><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>);
    case 'recomendacoes':
      return (<svg {...common}><circle cx="12" cy="12" r="9" /><path d="M8 12.5l2.7 2.7L16.5 9" /></svg>);
    case 'indique':
      return (<svg {...common}><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="6" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6" /></svg>);
    case 'ajuda':
      return (<svg {...common}><circle cx="12" cy="12" r="9" /><path d="M9.5 9.2a2.6 2.6 0 015 .9c0 1.7-2.5 2-2.5 3.4M12 17h.01" /></svg>);
  }
  return null;
}

/** Ponto/endereço capturado pelo celular (geolocalização + Nominatim). */
type LocationPatch = { address?: string; maps_url?: string; latitude?: string; longitude?: string };

/** Mescla o ponto/endereço capturado num formulário de localização: só
    preenche endereço/link vazios, nunca apaga o que já foi digitado.
    Genérico para servir ao formulário da profissional e ao do modal. */
function mergeLocationPatch<T extends { address: string; maps_url: string; latitude: string; longitude: string }>(
  f: T,
  patch: LocationPatch,
): T {
  return {
    ...f,
    latitude: patch.latitude ?? f.latitude,
    longitude: patch.longitude ?? f.longitude,
    maps_url: patch.maps_url !== undefined ? (f.maps_url.trim() ? f.maps_url : patch.maps_url) : f.maps_url,
    address: patch.address !== undefined ? (f.address.trim() ? f.address : patch.address) : f.address,
  };
}

export default function AdminPage() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  // Navegação do admin (menu lateral, como na Agenda Ágil) + sub-abas de cada
  // seção (as abas no topo do conteúdo, também como lá).
  const [nav, setNav] = useState<NavId>(() => (typeof window !== 'undefined' && window.innerWidth < 1024 ? 'calendario' : 'painel'));
  const [calView, setCalView] = useState<'diario' | 'semanal' | 'mensal' | 'lista'>('diario');
  const [agSub, setAgSub] = useState<'todos' | 'recorrencias' | 'indicadores'>('todos');
  const [cliSub, setCliSub] = useState<'lista' | 'adicionar' | 'top-faturamento' | 'top-frequencia' | 'sumidos' | 'furam'>('lista');
  const [svcSub, setSvcSub] = useState<'servicos' | 'categorias' | 'precificacao'>('servicos');
  // Filtro Ativos / Desativados dentro da aba Serviços.
  const [svcFilter, setSvcFilter] = useState<'todos' | 'ativos' | 'inativos'>('todos');
  // Filtro por profissional dentro da aba Serviços.
  const [svcProfessional, setSvcProfessional] = useState('');
  // Filtro por serviço na visão diária do Calendário.
  const [dayServiceFilter, setDayServiceFilter] = useState('');
  // Filtro por status na aba Agendamentos › Todos.
  const [agStatus, setAgStatus] = useState<'todos' | 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show'>('todos');
  // Paginação da lista de Clientes (20 por página, como na Agenda Ágil).
  const [cliPage, setCliPage] = useState(1);
  const [cfgSub, setCfgSub] = useState<'geral' | 'cadastrais' | 'pagamentos' | 'templates' | 'historico'>('geral');
  const [entSub, setEntSub] = useState<'lista' | 'formas' | 'fechamento'>('lista');
  const [saiSub, setSaiSub] = useState<'adicionar' | 'lista' | 'classificacoes'>('lista');
  const [anaSub, setAnaSub] = useState<'modelos' | 'preenchidas'>('modelos');
  const [pacSub, setPacSub] = useState<'vendidos' | 'modelos'>('vendidos');
  const [estSub, setEstSub] = useState<'produtos' | 'movimentacoes'>('produtos');
  const [proSub, setProSub] = useState<'todos' | 'comissoes'>('todos');
  const [finSub, setFinSub] = useState<'balanco' | 'servico' | 'pagamento' | 'conciliacao' | 'classificacao'>('balanco');
  const [reportYear, setReportYear] = useState(new Date().getFullYear());
  // Menu lateral no celular (desliza por cima) + busca do topo.
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [serviceSearch, setServiceSearch] = useState('');
  // Drawer "+ Novo agendamento" e menu "Folga Rápida" (topo).
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [folgaOpen, setFolgaOpen] = useState(false);
  const [folgaDate, setFolgaDate] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [dayISO, setDayISO] = useState(toISODate(new Date()));
  const [dayBookings, setDayBookings] = useState<BookingRow[]>([]);
  const [loadingDay, setLoadingDay] = useState(false);

  const [services, setServices] = useState<Service[]>([]);
  // true quando o SQL de depósito foi aplicado (aí a seção de sinal do
  // formulário de serviço pode ser editada).
  const [depositConfigAvailable, setDepositConfigAvailable] = useState(false);
  // true quando o SQL de foto foi aplicado (aí o campo de foto do
  // formulário de serviço pode ser editado).
  const [photoAvailable, setPhotoAvailable] = useState(false);
  // true enquanto o navegador reduz a foto escolhida (não deixa salvar no meio).
  const [photoProcessing, setPhotoProcessing] = useState(false);
  const [editingService, setEditingService] = useState<Partial<Service> | null>(null);
  const [serviceForm, setServiceForm] = useState({
    name: '', description: '', price: '', duration: '', is_active: true, professional_id: '',
    deposit_type: 'percent' as 'percent' | 'fixed', deposit_percent: '50', deposit_fixed: '',
    allow_full_payment: false, photo_url: '',
  });

  const [professionals, setProfessionals] = useState<Professional[]>([]);
  // true quando o SQL de localização foi aplicado (aí os campos de endereço
  // do formulário de profissional podem ser salvos).
  const [locationAvailable, setLocationAvailable] = useState(false);
  const [editingProfessional, setEditingProfessional] = useState<Partial<Professional> | null>(null);
  const [professionalForm, setProfessionalForm] = useState({ name: '', title: '', active: true, sort_order: '', commission_rate: '', whatsapp: '', address: '', maps_url: '', latitude: '', longitude: '' });
  // Captura da localização exata pelo celular/navegador.
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  // Página "📍 Localização" do menu "⋮ Mais opções": edita a localização
  // do estúdio sem precisar entrar em Profissionais → Editar.
  const [locationPageOpen, setLocationPageOpen] = useState(false);
  const [locationProfessionalId, setLocationProfessionalId] = useState('');
  const [locationProfessionalName, setLocationProfessionalName] = useState('');
  const [locationForm, setLocationForm] = useState({ address: '', maps_url: '', latitude: '', longitude: '' });
  const [locationPageMessage, setLocationPageMessage] = useState('');
  const [professionalFilter, setProfessionalFilter] = useState('');

  const [hours, setHours] = useState<BusinessHour[]>([]);

  // Pacotes de sessões.
  const [packageModels, setPackageModels] = useState<PackageModel[]>([]);
  const [packagePurchases, setPackagePurchases] = useState<PackagePurchase[]>([]);
  const [packagesAvailable, setPackagesAvailable] = useState(false);
  const [packagesError, setPackagesError] = useState('');
  const [editingModel, setEditingModel] = useState<Partial<PackageModel> | null>(null);
  const [modelForm, setModelForm] = useState({
    name: '', description: '', service_id: '', sessions_total: '', price: '', is_active: true,
  });
  const [sellingPackage, setSellingPackage] = useState(false);
  const [saleForm, setSaleForm] = useState({
    package_model_id: '', customer_name: '', customer_phone: '', price_paid: '',
  });

  // Estoque.
  const [stockProducts, setStockProducts] = useState<StockProduct[]>([]);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [stockUsage, setStockUsage] = useState<ServiceStockUsage[]>([]);
  const [stockAvailable, setStockAvailable] = useState(false);
  const [stockError, setStockError] = useState('');
  const [editingProduct, setEditingProduct] = useState<Partial<StockProduct> | null>(null);
  const [productForm, setProductForm] = useState({
    name: '', unit: 'un', quantity: '', min_quantity: '', cost: '', is_active: true,
  });
  const [movementForm, setMovementForm] = useState({
    product_id: '', kind: 'in' as 'in' | 'out' | 'adjust', quantity: '', reason: '',
  });
  const [usageForm, setUsageForm] = useState({
    service_id: '', product_id: '', quantity_per_service: '',
  });

  // Anamnese digital.
  const [anamneseTemplates, setAnamneseTemplates] = useState<AnamneseTemplate[]>([]);
  const [anamneseResponses, setAnamneseResponses] = useState<AnamneseResponse[]>([]);
  const [anamneseBookings, setAnamneseBookings] = useState<AnamneseBooking[]>([]);
  const [anamneseAvailable, setAnamneseAvailable] = useState(false);
  const [anamneseError, setAnamneseError] = useState('');
  const [editingTemplate, setEditingTemplate] = useState<Partial<AnamneseTemplate> | null>(null);
  const [templateForm, setTemplateForm] = useState({
    name: '', is_default: false, questions: [] as AnamneseQuestion[],
  });
  const [anamneseLinks, setAnamneseLinks] = useState<Record<string, string>>({});
  const [expandedResponse, setExpandedResponse] = useState<string | null>(null);

  // Recorrências.
  const [recurrences, setRecurrences] = useState<Recurrence[]>([]);
  const [recurrencesAvailable, setRecurrencesAvailable] = useState(false);
  const [recurrencesError, setRecurrencesError] = useState('');
  const [creatingRecurrence, setCreatingRecurrence] = useState(false);
  const [recurrenceForm, setRecurrenceForm] = useState({
    service_id: '', professional_id: '', customer_name: '', customer_phone: '',
    frequency: 'weekly' as 'weekly' | 'biweekly' | 'monthly',
    occurrences: '', start_date: '', start_time: '', payment_method: 'pix' as 'pix' | 'card',
  });
  const [recurrenceResult, setRecurrenceResult] = useState<{
    created: { date: string; time: string }[];
    skipped: { date: string; reason: string }[];
  } | null>(null);
  const [expandedRecurrence, setExpandedRecurrence] = useState<string | null>(null);
  const [recurrenceOccurrences, setRecurrenceOccurrences] = useState<BookingRow[]>([]);

  // Financeiro completo: caixa, comissões, fechamento.
  const [financeAvailable, setFinanceAvailable] = useState(false);
  const [financeError, setFinanceError] = useState('');
  const [financeSummary, setFinanceSummary] = useState<FinanceSummary | null>(null);
  const [cashMovements, setCashMovements] = useState<CashMovement[]>([]);
  const [commissions, setCommissions] = useState<Commission[]>([]);
  const [cashClosures, setCashClosures] = useState<CashClosure[]>([]);
  const [cashPeriod, setCashPeriod] = useState<Period>('mes');
  const [cashFrom, setCashFrom] = useState('');
  const [cashTo, setCashTo] = useState('');
  const [cashCustomFrom, setCashCustomFrom] = useState('');
  const [cashCustomTo, setCashCustomTo] = useState('');
  const [cashMovementForm, setCashMovementForm] = useState({
    kind: 'in' as 'in' | 'out',
    category: 'Venda de produto',
    description: '',
    amount: '',
    movement_date: '',
    payment_method: 'cash' as 'pix' | 'card' | 'cash',
    professional_id: '',
  });
  const [closureForm, setClosureForm] = useState({ counted: '', note: '' });
  const [lastClosure, setLastClosure] = useState<{ expected: number; difference: number } | null>(null);

  // Clientes: bloqueio, faltosos, perdidos, QR da página pública.
  const [blockedClients, setBlockedClients] = useState<BlockedClient[]>([]);
  const [blockedAvailable, setBlockedAvailable] = useState(false);
  const [blockedError, setBlockedError] = useState('');
  const [noShowClients, setNoShowClients] = useState<NoShowClient[]>([]);
  const [lostClients, setLostClients] = useState<LostClient[]>([]);
  const [clientDays, setClientDays] = useState(60);
  const [blockForm, setBlockForm] = useState({ customer_name: '', customer_phone: '', reason: '' });
  const [qrDataUrl, setQrDataUrl] = useState('');

  // Clientes cadastradas: lista, importação e exportação CSV.
  const [registeredClients, setRegisteredClients] = useState<ClientRecord[]>([]);
  // Primeira carga de clientes concluída (o card "Novos clientes" do Painel
  // usa registeredClients, que começa vazio — sem a trava mostrava 0).
  const [clientsLoaded, setClientsLoaded] = useState(false);
  const [clientsAvailable, setClientsAvailable] = useState(false);
  const [clientsError, setClientsError] = useState('');
  const [clientSearch, setClientSearch] = useState('');
  const [importPreview, setImportPreview] = useState<null | {
    fileName: string;
    total: number;
    newRows: ClientCsvRow[];
    duplicates: number;
    invalid: ClientCsvInvalid[];
  }>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [period, setPeriod] = useState<Period>('mes');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');
  const [rangeBookings, setRangeBookings] = useState<BookingRow[]>([]);
  const [loadingRange, setLoadingRange] = useState(false);
  // Primeira carga do período concluída — os KPIs do Painel/Indicadores só
  // mostram valores depois dela; antes, mostram "Carregando…" (nunca um
  // valor parcial: rangeBookings começa vazio e é compartilhado entre as
  // seções, então sem a trava o primeiro paint mostrava R$ 0,00 ou o
  // período de outra seção).
  const [rangeLoaded, setRangeLoaded] = useState(false);
  // Geração da última chamada a loadRange — respostas de chamadas antigas
  // (troca rápida de período, duplo disparo na montagem) são ignoradas.
  const rangeGen = useRef(0);
  const [reminders, setReminders] = useState<RemindersResponse | null>(null);
  const [reminderSending, setReminderSending] = useState('');
  const [payoutSaving, setPayoutSaving] = useState('');
  const [payoutError, setPayoutError] = useState('');

  // Mercado Pago da vendedora (Split 1:1) — só status, nunca tokens.
  const [mpStatus, setMpStatus] = useState<MpConnection | null>(null);

  // "Adicionar cliente" virou página própria (aba Clientes). A tabela
  // clients não tem CPF, endereço nem observações — esses campos não existem
  // no formulário.
  const [clientForm, setClientForm] = useState({ firstName: '', lastName: '', phone: '', birthday: '', email: '' });
  const [clientSaving, setClientSaving] = useState(false);

  // Drawer "+ Novo agendamento" (cria o agendamento já confirmado, com o
  // sinal recebido direto pela profissional — ver POST /api/admin/bookings).
  const [nbServiceId, setNbServiceId] = useState('');
  const [nbProfessionalId, setNbProfessionalId] = useState('');
  const [nbDate, setNbDate] = useState('');
  const [nbTime, setNbTime] = useState('');
  const [nbSlots, setNbSlots] = useState<DaySlot[]>([]);
  const [nbLoadingSlots, setNbLoadingSlots] = useState(false);
  const [nbClientTab, setNbClientTab] = useState<'novo' | 'procurar'>('novo');
  const [nbClientSearch, setNbClientSearch] = useState('');
  const [nbCustomerName, setNbCustomerName] = useState('');
  const [nbCustomerPhone, setNbCustomerPhone] = useState('');
  const [nbCustomerCpf, setNbCustomerCpf] = useState('');
  const [nbCustomerEmail, setNbCustomerEmail] = useState('');
  const [nbPaymentMethod, setNbPaymentMethod] = useState<'pix' | 'card'>('pix');
  const [nbNotes, setNbNotes] = useState('');
  const [nbSaving, setNbSaving] = useState(false);

  // Painel (KPIs do mês vs. mês anterior) e Calendário semanal/mensal.
  const [painelPrev, setPainelPrev] = useState<BookingRow[]>([]);
  const [painelPrevLoading, setPainelPrevLoading] = useState(false);
  const [weekBookings, setWeekBookings] = useState<BookingRow[]>([]);
  const [monthBookings, setMonthBookings] = useState<BookingRow[]>([]);
  const [calMonth, setCalMonth] = useState(() => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`;
  });

  // Relatórios financeiro (tabelas mensais JAN–DEZ do ano escolhido).
  const [reportBookings, setReportBookings] = useState<BookingRow[]>([]);
  const [reportCash, setReportCash] = useState<CashMovement[]>([]);
  const [reportLoading, setReportLoading] = useState(false);
  // Primeira carga de Relatórios concluída — o "Carregando..." só aparece
  // antes dela; depois que há dados na tela, nunca mais fica preso (bug A:
  // sem timeout no fetch, a promise podia ficar pendente para sempre).
  const [reportLoaded, setReportLoaded] = useState(false);

  // Precificação (aba Serviços): calculadora local, sem salvar no banco —
  // custos fixos, deduções e meta de lucro geram o preço sugerido.
  const [priceCosts, setPriceCosts] = useState({ rent: '', utilities: '', staff: '', accountant: '', prolabore: '', taxes: '', other: '' });
  const [priceTaxPct, setPriceTaxPct] = useState('');
  const [priceFeePct, setPriceFeePct] = useState('');
  const [priceProfitPct, setPriceProfitPct] = useState('');

  // Recomendações: itens dispensados (só nesta sessão).
  const [dismissedTips, setDismissedTips] = useState<string[]>([]);

  useEffect(() => {
    checkSession().then(setAuthed).catch(() => setAuthed(false));
  }, []);

  useEffect(() => {
    if (!authed) return;
    loadDay(dayISO);
    loadServices();
    loadProfessionals();
    loadHours();
    loadPackages();
    loadStock();
    loadAnamnese();
    loadRecurrences();
    loadClients(clientDays);
    applyCashPeriod('mes');
    applyPeriod('mes');
    loadReminders();
    fetchMpConnection().then(setMpStatus).catch(() => setMpStatus(null));
    // Volta do OAuth: ?tab=pagamentos&mp=conectado|erro|erro_config|erro_vinculo|erro_profissional
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') === 'pagamentos') {
      setNav('configuracoes');
      setCfgSub('pagamentos');
    }
    const mp = params.get('mp');
    if (mp === 'conectado') setNotice('Mercado Pago conectado! Os próximos sinais dessa profissional caem direto na conta dela.');
    else if (mp === 'erro_config') setError('Faltam as variáveis MP_APP_CLIENT_ID e MP_APP_CLIENT_SECRET na Vercel.');
    else if (mp === 'erro_vinculo') setError('Esta conta Mercado Pago já está vinculada a outra profissional. Cada profissional usa a própria conta.');
    else if (mp === 'erro_profissional') setError('Profissional inválida para conectar o Mercado Pago.');
    else if (mp === 'erro') setError('Não foi possível conectar o Mercado Pago. Tente de novo.');
    if (mp) window.history.replaceState(null, '', window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed]);

  // Carga por seção: Painel (mês anterior), Calendário (semana/mês) e
  // Relatórios (ano inteiro) usam os endpoints que já existem.
  useEffect(() => {
    if (!authed) return;
    if (nav === 'painel') {
      const [pf, pt] = periodBounds('mes_anterior', '', '');
      setPainelPrevLoading(true);
      fetchBookingsForRange(pf, pt)
        .then(setPainelPrev)
        .catch(() => {})
        .finally(() => setPainelPrevLoading(false));
      // Os KPIs do Painel são rotulados "(mês atual)" — garante que o período
      // compartilhado volte ao mês atual (outra seção pode tê-lo mudado).
      applyPeriod('mes');
    }
    if (nav === 'calendario' && calView === 'semanal') {
      const [wf, wt] = periodBounds('semana', '', '');
      fetchBookingsForRange(wf, wt).then(setWeekBookings).catch(() => {});
    }
    if (nav === 'calendario' && calView === 'mensal') {
      fetchBookingsForMonth(Number(calMonth.slice(0, 4)), Number(calMonth.slice(5, 7)))
        .then(setMonthBookings)
        .catch(() => {});
    }
    if (nav === 'relatorios') {
      setReportLoading(true);
      Promise.all([
        fetchBookingsForRange(`${reportYear}-01-01`, `${reportYear}-12-31`),
        fetchCashMovements(`${reportYear}-01-01`, `${reportYear}-12-31`),
      ])
        .then(([b, c]) => {
          setReportBookings(b);
          setReportCash(c);
          setReportLoaded(true);
        })
        .catch(() => {})
        .finally(() => setReportLoading(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed, nav, calView, calMonth, reportYear]);

  async function loadDay(iso: string) {
    setLoadingDay(true);
    setError('');
    try {
      setDayBookings(await fetchBookingsForDate(iso));
    } catch (err: any) {
      if (err?.status === 401) setAuthed(false);
      else setError(err?.message || 'Erro ao carregar a agenda');
    } finally {
      setLoadingDay(false);
    }
  }

  async function loadProfessionals() {
    try {
      const { professionals: list, location_available } = await fetchAllProfessionals();
      setProfessionals(list);
      setLocationAvailable(location_available);
    } catch (err: any) {
      if (err?.status === 401) setAuthed(false);
    }
  }

  async function loadServices() {
    try {
      const { services, deposit_config_available, photo_available } = await fetchAllServices();
      setServices(services);
      setDepositConfigAvailable(deposit_config_available);
      setPhotoAvailable(photo_available);
    } catch (err: any) {
      if (err?.status === 401) setAuthed(false);
    }
  }

  async function loadHours() {
    try {
      setHours(await fetchAdminBusinessHours());
    } catch (err: any) {
      if (err?.status === 401) setAuthed(false);
    }
  }

  async function loadPackages() {
    try {
      const [modelsRes, purchasesRes] = await Promise.all([
        fetchPackageModels(),
        fetchPackagePurchases(),
      ]);
      setPackageModels(modelsRes.models);
      setPackagePurchases(purchasesRes.purchases);
      setPackagesAvailable(modelsRes.available);
      setPackagesError(modelsRes.available ? '' : modelsRes.error || '');
    } catch (err: any) {
      if (err?.status === 401) setAuthed(false);
    }
  }

  async function loadStock() {
    try {
      const [productsRes, movements, usage] = await Promise.all([
        fetchStockProducts(),
        fetchStockMovements(),
        fetchServiceStockUsage(),
      ]);
      setStockProducts(productsRes.products);
      setStockMovements(movements);
      setStockUsage(usage);
      setStockAvailable(productsRes.available);
      setStockError(productsRes.available ? '' : productsRes.error || '');
    } catch (err: any) {
      if (err?.status === 401) setAuthed(false);
    }
  }

  async function loadAnamnese() {
    try {
      const [templatesRes, responses, bookings] = await Promise.all([
        fetchAnamneseTemplates(),
        fetchAnamneseResponses(),
        fetchAnamneseBookings(),
      ]);
      setAnamneseTemplates(templatesRes.templates);
      setAnamneseResponses(responses);
      setAnamneseBookings(bookings);
      setAnamneseAvailable(templatesRes.available);
      setAnamneseError(templatesRes.available ? '' : templatesRes.error || '');
    } catch (err: any) {
      if (err?.status === 401) setAuthed(false);
    }
  }

  async function loadRecurrences() {
    try {
      const res = await fetchRecurrences();
      setRecurrences(res.recurrences);
      setRecurrencesAvailable(res.available);
      setRecurrencesError(res.available ? '' : res.error || '');
    } catch (err: any) {
      if (err?.status === 401) setAuthed(false);
    }
  }

  async function loadClients(days: number) {
    try {
      const [blockedRes, noshow, lost, clientsRes] = await Promise.all([
        fetchBlockedClients(),
        fetchNoShowClients(days),
        fetchLostClients(days),
        fetchClients(),
      ]);
      setBlockedClients(blockedRes.blocked);
      setBlockedAvailable(blockedRes.available);
      setBlockedError(blockedRes.available ? '' : blockedRes.error || '');
      setNoShowClients(noshow);
      setLostClients(lost);
      setRegisteredClients(clientsRes.clients);
      setClientsAvailable(clientsRes.available);
      setClientsError(clientsRes.available ? '' : clientsRes.error || '');
    } catch (err: any) {
      if (err?.status === 401) setAuthed(false);
    } finally {
      setClientsLoaded(true);
    }
  }

  // QR da página pública (gerado no navegador, sem servidor).
  useEffect(() => {
    if ((nav !== 'pagina' && nav !== 'clientes') || qrDataUrl) return;
    QRCode.toDataURL(window.location.origin, { width: 256, margin: 1 })
      .then((url) => setQrDataUrl(url))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav]);

  async function loadFinance(from: string, to: string) {
    try {
      const [summaryRes, movements, commissionsList, closures] = await Promise.all([
        fetchFinanceSummary(from, to),
        fetchCashMovements(from, to),
        fetchCommissions(from, to),
        fetchCashClosures(),
      ]);
      setFinanceSummary(summaryRes.summary);
      setCashMovements(movements);
      setCommissions(commissionsList);
      setCashClosures(closures);
      setFinanceAvailable(summaryRes.available);
      setFinanceError(summaryRes.available ? '' : summaryRes.error || '');
    } catch (err: any) {
      if (err?.status === 401) setAuthed(false);
    }
  }

  function applyCashPeriod(next: Period, from?: string, to?: string) {
    const [f, t] = periodBounds(next, from ?? cashCustomFrom, to ?? cashCustomTo);
    setCashPeriod(next);
    setCashFrom(f);
    setCashTo(t);
    loadFinance(f, t);
  }

  async function loadRange(from: string, to: string) {
    const gen = ++rangeGen.current;
    setLoadingRange(true);
    setRangeLoaded(false);
    try {
      const rows = await fetchBookingsForRange(from, to);
      if (rangeGen.current !== gen) return; // resposta defasada — ignora
      setRangeBookings(rows);
      setRangeLoaded(true);
    } catch (err: any) {
      if (rangeGen.current !== gen) return;
      if (err?.status === 401) setAuthed(false);
      else setError(err?.message || 'Erro ao carregar os agendamentos do período');
      setRangeLoaded(true); // tentativa encerrada — mostra o que há, com o erro acima
    } finally {
      if (rangeGen.current === gen) setLoadingRange(false);
    }
  }

  function applyPeriod(next: Period, from?: string, to?: string) {
    const [f, t] = periodBounds(next, from ?? customFrom, to ?? customTo);
    setPeriod(next);
    setRangeFrom(f);
    setRangeTo(t);
    loadRange(f, t);
  }

  async function loadReminders() {
    try {
      setReminders(await fetchReminders());
    } catch {
      setReminders(null);
    }
  }

  // Recarrega todos os dados do painel (a agenda não se atualiza sozinha:
  // reserva criada em outra aba só aparece com refresh manual).
  async function reloadAll() {
    setError('');
    await Promise.all([
      loadDay(dayISO),
      loadServices(),
      loadProfessionals(),
      loadHours(),
      loadPackages(),
      loadStock(),
      loadAnamnese(),
      loadRecurrences(),
      loadClients(clientDays),
      cashFrom && cashTo ? loadFinance(cashFrom, cashTo) : Promise.resolve(),
      rangeFrom && rangeTo ? loadRange(rangeFrom, rangeTo) : Promise.resolve(),
      loadReminders(),
    ]);
    flash('Dados atualizados.');
  }

  // --- navegação -------------------------------------------------------------
  function goNav(next: NavId) {
    setNav(next);
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  }

  // Converte "1.234,56" para número (calculadora de precificação).
  function numBRL(v: string): number {
    const n = Number(v.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }

  // Mês do Calendário › Mensal (AAAA-MM).
  function shiftMonth(delta: number) {
    const [y, m] = calMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setCalMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }

  // Busca do topo: procura cliente, serviço ou profissional pelo nome e pula
  // para a seção certa com o filtro já aplicado.
  function handleTopSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = searchQuery.trim().toLowerCase();
    if (!q) return;
    const digits = searchQuery.replace(/\D/g, '');
    const client = registeredClients.find(
      (c) => c.name.toLowerCase().includes(q) || (digits && c.phone.includes(digits)),
    );
    if (client) {
      setClientSearch(client.name);
      setCliSub('lista');
      goNav('clientes');
      return;
    }
    const service = services.find((s) => s.name.toLowerCase().includes(q));
    if (service) {
      setServiceSearch(service.name);
      setSvcSub('servicos');
      goNav('servicos');
      return;
    }
    const prof = professionals.find((p) => p.name.toLowerCase().includes(q));
    if (prof) {
      setProSub('todos');
      goNav('profissionais');
      return;
    }
    setError(`Nada encontrado para "${searchQuery.trim()}".`);
  }

  // --- adicionar cliente (página própria) ------------------------------------
  async function submitClientForm(e: React.FormEvent) {
    e.preventDefault();
    const name = `${clientForm.firstName.trim()} ${clientForm.lastName.trim()}`.trim();
    let phone = clientForm.phone.replace(/\D/g, '');
    if (phone.length > 11 && phone.startsWith('55')) phone = phone.slice(2);
    if (name.length < 2) return setError('Informe o nome da cliente');
    if (phone.length < 10 || phone.length > 11) return setError('WhatsApp inválido — use só números com DDD');
    setClientSaving(true);
    try {
      const res = await createClient({
        name,
        phone,
        email: clientForm.email.trim() || undefined,
        birthday: clientForm.birthday || undefined,
      });
      setCliSub('lista');
      setClientForm({ firstName: '', lastName: '', phone: '', birthday: '', email: '' });
      flash(res.duplicate ? 'Essa cliente já estava cadastrada.' : 'Cliente cadastrada.');
      loadClients(clientDays);
    } catch (err: any) {
      setError(err?.message || 'Erro ao cadastrar cliente');
    } finally {
      setClientSaving(false);
    }
  }

  // --- drawer "+ Novo agendamento" -------------------------------------------
  function openDrawer() {
    const firstService = services.find((s) => s.is_active) ?? services[0];
    setNbServiceId(firstService?.id ?? '');
    setNbProfessionalId(firstService?.professional_id ?? '');
    setNbDate(toISODate(new Date()));
    setNbTime('');
    setNbSlots([]);
    setNbClientTab('novo');
    setNbClientSearch('');
    setNbCustomerName('');
    setNbCustomerPhone('');
    setNbCustomerCpf('');
    setNbCustomerEmail('');
    setNbPaymentMethod('pix');
    setNbNotes('');
    setDrawerOpen(true);
  }

  async function loadNbSlots(serviceId: string, date: string, professionalId: string) {
    const svc = services.find((s) => s.id === serviceId);
    if (!svc || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setNbSlots([]);
      return;
    }
    setNbLoadingSlots(true);
    try {
      const { slots } = await getDaySlots(date, svc.duration_minutes, professionalId || undefined);
      setNbSlots(slots);
    } catch {
      setNbSlots([]);
    } finally {
      setNbLoadingSlots(false);
    }
  }

  async function submitNewBooking(e: React.FormEvent) {
    e.preventDefault();
    if (!nbServiceId) return setError('Escolha o serviço');
    if (!nbDate) return setError('Escolha a data');
    if (!nbTime) return setError('Escolha o horário');
    const name = nbCustomerName.trim();
    let phone = nbCustomerPhone.replace(/\D/g, '');
    if (phone.length > 11 && phone.startsWith('55')) phone = phone.slice(2);
    if (name.length < 2) return setError('Informe o nome da cliente');
    if (phone.length < 10 || phone.length > 11) return setError('WhatsApp inválido — use só números com DDD');
    setNbSaving(true);
    try {
      await createAdminBooking({
        service_id: nbServiceId,
        professional_id: nbProfessionalId || undefined,
        booking_date: nbDate,
        start_time: nbTime,
        customer_name: name,
        customer_phone: phone,
        customer_cpf: nbCustomerCpf.replace(/\D/g, '') || undefined,
        customer_email: nbCustomerEmail.trim() || undefined,
        payment_method: nbPaymentMethod,
        admin_notes: nbNotes.trim() || undefined,
      });
      setDrawerOpen(false);
      flash('Agendamento criado e confirmado.');
      loadDay(nbDate);
      if (rangeFrom && rangeTo) loadRange(rangeFrom, rangeTo);
    } catch (err: any) {
      setError(err?.message || 'Erro ao criar agendamento');
    } finally {
      setNbSaving(false);
    }
  }

  // --- pacotes ---------------------------------------------------------------
  function openModelForm(m?: PackageModel) {
    if (m) {
      setEditingModel(m);
      setModelForm({
        name: m.name,
        description: m.description || '',
        service_id: m.service_id,
        sessions_total: String(m.sessions_total),
        price: (m.price_cents / 100).toFixed(2).replace('.', ','),
        is_active: m.is_active,
      });
    } else {
      setEditingModel({});
      setModelForm({
        name: '',
        description: '',
        service_id: services.find((s) => s.is_active)?.id ?? '',
        sessions_total: '',
        price: '',
        is_active: true,
      });
    }
  }

  async function submitModelForm(e: React.FormEvent) {
    e.preventDefault();
    const sessions = Number(modelForm.sessions_total);
    const priceCents = Math.round(Number(modelForm.price.replace(',', '.')) * 100);
    if (!modelForm.name.trim()) return setError('Informe o nome do pacote');
    if (!modelForm.service_id) return setError('Escolha o serviço do pacote');
    if (!Number.isInteger(sessions) || sessions <= 0) return setError('Número de sessões inválido');
    if (!Number.isFinite(priceCents) || priceCents <= 0) return setError('Preço inválido');
    try {
      await savePackageModel({
        id: editingModel?.id,
        name: modelForm.name.trim(),
        description: modelForm.description.trim() || null,
        service_id: modelForm.service_id,
        sessions_total: sessions,
        price_cents: priceCents,
        is_active: modelForm.is_active,
      });
      setEditingModel(null);
      flash('Pacote salvo.');
      loadPackages();
    } catch (err: any) {
      setError(err?.message || 'Erro ao salvar pacote');
    }
  }

  async function submitSaleForm(e: React.FormEvent) {
    e.preventDefault();
    const phone = saleForm.customer_phone.replace(/\D/g, '');
    if (!saleForm.package_model_id) return setError('Escolha o pacote');
    if (!saleForm.customer_name.trim()) return setError('Informe o nome da cliente');
    if (phone.length < 10 || phone.length > 11) return setError('Informe um WhatsApp válido com DDD');
    const pricePaid = saleForm.price_paid.trim()
      ? Math.round(Number(saleForm.price_paid.replace(',', '.')) * 100)
      : undefined;
    if (pricePaid !== undefined && (!Number.isFinite(pricePaid) || pricePaid < 0)) {
      return setError('Valor pago inválido');
    }
    try {
      await sellPackage({
        package_model_id: saleForm.package_model_id,
        customer_name: saleForm.customer_name.trim(),
        customer_phone: phone,
        price_paid_cents: pricePaid,
      });
      setSellingPackage(false);
      setSaleForm({ package_model_id: '', customer_name: '', customer_phone: '', price_paid: '' });
      flash('Pacote vendido.');
      loadPackages();
    } catch (err: any) {
      setError(err?.message || 'Erro ao vender pacote');
    }
  }

  // --- estoque ---------------------------------------------------------------
  function openProductForm(p?: StockProduct) {
    if (p) {
      setEditingProduct(p);
      setProductForm({
        name: p.name,
        unit: p.unit,
        quantity: String(p.quantity),
        min_quantity: String(p.min_quantity),
        cost: p.cost_cents === null ? '' : (p.cost_cents / 100).toFixed(2).replace('.', ','),
        is_active: p.is_active,
      });
    } else {
      setEditingProduct({});
      setProductForm({ name: '', unit: 'un', quantity: '0', min_quantity: '0', cost: '', is_active: true });
    }
  }

  async function submitProductForm(e: React.FormEvent) {
    e.preventDefault();
    const quantity = Number(productForm.quantity.replace(',', '.'));
    const minQuantity = Number(productForm.min_quantity.replace(',', '.'));
    const costCents = productForm.cost.trim()
      ? Math.round(Number(productForm.cost.replace(',', '.')) * 100)
      : null;
    if (!productForm.name.trim()) return setError('Informe o nome do produto');
    if (!Number.isFinite(quantity) || quantity < 0) return setError('Quantidade inválida');
    if (!Number.isFinite(minQuantity) || minQuantity < 0) return setError('Quantidade mínima inválida');
    if (costCents !== null && (!Number.isFinite(costCents) || costCents < 0)) {
      return setError('Custo inválido');
    }
    try {
      await saveStockProduct({
        id: editingProduct?.id,
        name: productForm.name.trim(),
        unit: productForm.unit.trim() || 'un',
        quantity,
        min_quantity: minQuantity,
        cost_cents: costCents,
        is_active: productForm.is_active,
      });
      setEditingProduct(null);
      flash('Produto salvo.');
      loadStock();
    } catch (err: any) {
      setError(err?.message || 'Erro ao salvar produto');
    }
  }

  async function submitMovementForm(e: React.FormEvent) {
    e.preventDefault();
    const quantity = Number(movementForm.quantity.replace(',', '.'));
    if (!movementForm.product_id) return setError('Escolha o produto');
    if (!Number.isFinite(quantity) || quantity <= 0) return setError('Quantidade inválida');
    try {
      await saveStockMovement({
        product_id: movementForm.product_id,
        kind: movementForm.kind,
        quantity,
        reason: movementForm.reason.trim() || undefined,
      });
      setMovementForm({ product_id: '', kind: 'in', quantity: '', reason: '' });
      flash('Movimentação registrada.');
      loadStock();
    } catch (err: any) {
      setError(err?.message || 'Erro ao movimentar estoque');
    }
  }

  async function submitUsageForm(e: React.FormEvent) {
    e.preventDefault();
    const qty = Number(usageForm.quantity_per_service.replace(',', '.'));
    if (!usageForm.service_id) return setError('Escolha o serviço');
    if (!usageForm.product_id) return setError('Escolha o produto');
    if (!Number.isFinite(qty) || qty <= 0) return setError('Quantidade por atendimento inválida');
    try {
      await saveServiceStockUsage({
        service_id: usageForm.service_id,
        product_id: usageForm.product_id,
        quantity_per_service: qty,
      });
      setUsageForm({ service_id: '', product_id: '', quantity_per_service: '' });
      flash('Consumo por serviço salvo.');
      loadStock();
    } catch (err: any) {
      setError(err?.message || 'Erro ao salvar consumo');
    }
  }

  async function removeUsage(serviceId: string, productId: string) {
    if (!window.confirm('Remover este consumo do serviço?')) return;
    try {
      await deleteServiceStockUsage(serviceId, productId);
      flash('Consumo removido.');
      loadStock();
    } catch (err: any) {
      setError(err?.message || 'Erro ao remover consumo');
    }
  }

  // --- anamnese --------------------------------------------------------------
  function openTemplateForm(t?: AnamneseTemplate) {
    if (t) {
      setEditingTemplate(t);
      setTemplateForm({
        name: t.name,
        is_default: t.is_default,
        questions: t.questions.map((q) => ({ ...q })),
      });
    } else {
      setEditingTemplate({});
      setTemplateForm({
        name: '',
        is_default: anamneseTemplates.length === 0,
        questions: [
          { id: 'q1', label: '', type: 'textarea', required: false },
        ],
      });
    }
  }

  function updateTemplateQuestion(index: number, patch: Partial<AnamneseQuestion>) {
    setTemplateForm((prev) => ({
      ...prev,
      questions: prev.questions.map((q, i) => (i === index ? { ...q, ...patch } : q)),
    }));
  }

  function addTemplateQuestion() {
    setTemplateForm((prev) => ({
      ...prev,
      questions: [
        ...prev.questions,
        { id: `q${prev.questions.length + 1}`, label: '', type: 'textarea' as const, required: false },
      ],
    }));
  }

  function removeTemplateQuestion(index: number) {
    setTemplateForm((prev) => ({
      ...prev,
      questions: prev.questions.filter((_, i) => i !== index),
    }));
  }

  async function submitTemplateForm(e: React.FormEvent) {
    e.preventDefault();
    if (!templateForm.name.trim()) return setError('Informe o nome do modelo');
    if (templateForm.questions.length === 0) return setError('Adicione pelo menos 1 pergunta');
    if (templateForm.questions.some((q) => !q.label.trim())) {
      return setError('Toda pergunta precisa de um texto');
    }
    try {
      await saveAnamneseTemplate({
        id: editingTemplate?.id,
        name: templateForm.name.trim(),
        is_default: templateForm.is_default,
        questions: templateForm.questions.map((q, i) => ({
          ...q,
          id: q.id || `q${i + 1}`,
          label: q.label.trim(),
        })),
      });
      setEditingTemplate(null);
      flash('Modelo de anamnese salvo.');
      loadAnamnese();
    } catch (err: any) {
      setError(err?.message || 'Erro ao salvar modelo');
    }
  }

  async function removeTemplate(id: string) {
    if (!window.confirm('Apagar este modelo de anamnese?')) return;
    try {
      await deleteAnamneseTemplate(id);
      flash('Modelo apagado.');
      loadAnamnese();
    } catch (err: any) {
      setError(err?.message || 'Erro ao apagar modelo');
    }
  }

  async function handleGenerateLink(booking: AnamneseBooking) {
    try {
      const { url } = await generateAnamneseLink(booking.id);
      setAnamneseLinks((prev) => ({ ...prev, [booking.id]: url }));
      flash('Link gerado.');
    } catch (err: any) {
      setError(err?.message || 'Erro ao gerar link');
    }
  }

  function anamneseWhatsAppUrl(booking: AnamneseBooking, url: string) {
    const text = `Olá, ${booking.customer_name}! Antes do seu atendimento de ${booking.service_name} no dia ${booking.booking_date} às ${booking.start_time.slice(0, 5)}, preencha sua anamnese aqui: ${url}`;
    return `https://wa.me/55${booking.customer_phone}?text=${encodeURIComponent(text)}`;
  }

  // --- recorrências ----------------------------------------------------------
  async function submitRecurrenceForm(e: React.FormEvent) {
    e.preventDefault();
    const phone = recurrenceForm.customer_phone.replace(/\D/g, '');
    const occurrences = Number(recurrenceForm.occurrences);
    if (!recurrenceForm.service_id) return setError('Escolha o serviço');
    if (recurrenceForm.customer_name.trim().length < 2) return setError('Informe o nome da cliente');
    if (phone.length < 10 || phone.length > 11) return setError('Informe um WhatsApp válido com DDD');
    if (!Number.isInteger(occurrences) || occurrences < 2 || occurrences > 52) {
      return setError('Número de sessões inválido (2 a 52)');
    }
    if (!recurrenceForm.start_date) return setError('Informe a data da primeira sessão');
    if (!recurrenceForm.start_time) return setError('Informe o horário');
    try {
      const result = await createRecurrence({
        service_id: recurrenceForm.service_id,
        professional_id: recurrenceForm.professional_id || undefined,
        customer_name: recurrenceForm.customer_name.trim(),
        customer_phone: phone,
        frequency: recurrenceForm.frequency,
        occurrences,
        start_date: recurrenceForm.start_date,
        start_time: recurrenceForm.start_time,
        payment_method: recurrenceForm.payment_method,
      });
      setRecurrenceResult({ created: result.created, skipped: result.skipped });
      setCreatingRecurrence(false);
      setRecurrenceForm({
        service_id: '', professional_id: '', customer_name: '', customer_phone: '',
        frequency: 'weekly', occurrences: '', start_date: '', start_time: '', payment_method: 'pix',
      });
      flash(`Série criada: ${result.created.length} sessões agendadas.`);
      loadRecurrences();
    } catch (err: any) {
      setError(err?.message || 'Erro ao criar recorrência');
    }
  }

  async function toggleRecurrenceOccurrences(id: string) {
    if (expandedRecurrence === id) {
      setExpandedRecurrence(null);
      return;
    }
    try {
      const rows = await fetchRecurrenceOccurrences(id);
      setRecurrenceOccurrences(rows);
      setExpandedRecurrence(id);
    } catch (err: any) {
      setError(err?.message || 'Erro ao carregar ocorrências');
    }
  }

  async function handleCancelRecurrence(id: string) {
    if (!window.confirm('Cancelar esta série? As sessões pendentes futuras serão canceladas. As confirmadas (sinal pago) ficam.')) return;
    try {
      const { cancelled } = await cancelRecurrence(id);
      flash(`Série cancelada (${cancelled} sessões pendentes canceladas).`);
      loadRecurrences();
    } catch (err: any) {
      setError(err?.message || 'Erro ao cancelar série');
    }
  }

  // --- clientes (bloqueio) ---------------------------------------------------
  async function submitBlockForm(e: React.FormEvent) {
    e.preventDefault();
    const phone = blockForm.customer_phone.replace(/\D/g, '');
    if (blockForm.customer_name.trim().length < 2) return setError('Informe o nome da cliente');
    if (phone.length < 10 || phone.length > 11) return setError('Informe um WhatsApp válido com DDD');
    try {
      await blockClient({
        customer_phone: phone,
        customer_name: blockForm.customer_name.trim(),
        reason: blockForm.reason.trim() || undefined,
      });
      setBlockForm({ customer_name: '', customer_phone: '', reason: '' });
      flash('Cliente bloqueada para agendamento online.');
      loadClients(clientDays);
    } catch (err: any) {
      setError(err?.message || 'Erro ao bloquear cliente');
    }
  }

  async function handleUnblock(id: string, name: string) {
    if (!window.confirm(`Desbloquear ${name}? Ela volta a poder agendar pelo site.`)) return;
    try {
      await unblockClient(id);
      flash('Cliente desbloqueada.');
      loadClients(clientDays);
    } catch (err: any) {
      setError(err?.message || 'Erro ao desbloquear cliente');
    }
  }

  // --- clientes cadastradas: importar/exportar CSV (formato Agenda Ágil) ---
  const registeredPhones = new Set(registeredClients.map((c) => c.phone));
  const filteredClients = registeredClients.filter((c) => {
    const q = clientSearch.trim().toLowerCase();
    if (!q) return true;
    const digits = q.replace(/\D/g, '');
    return (
      c.name.toLowerCase().includes(q) ||
      (digits.length >= 3 && c.phone.includes(digits))
    );
  });
  // Paginação da lista de Clientes (20 por página).
  const CLI_PAGE_SIZE = 20;
  const cliPages = Math.max(1, Math.ceil(filteredClients.length / CLI_PAGE_SIZE));
  const cliPageSafe = Math.min(cliPage, cliPages);
  const pageClients = filteredClients.slice((cliPageSafe - 1) * CLI_PAGE_SIZE, cliPageSafe * CLI_PAGE_SIZE);

  async function handleImportFile(file: File) {
    setError('');
    try {
      const text = await file.text();
      const { rows, invalid, totalLines } = parseClientsCsv(text);
      const seen = new Set<string>();
      const newRows: ClientCsvRow[] = [];
      let duplicates = 0;
      for (const r of rows) {
        if (registeredPhones.has(r.phone) || seen.has(r.phone)) {
          duplicates++;
          continue;
        }
        seen.add(r.phone);
        newRows.push(r);
      }
      setImportPreview({ fileName: file.name, total: totalLines, newRows, duplicates, invalid });
    } catch {
      setError('Não consegui ler esse arquivo — envie um CSV exportado do Agenda Ágil.');
    }
  }

  async function confirmImport() {
    if (!importPreview || importing) return;
    setImporting(true);
    setError('');
    try {
      const res = await importClients(importPreview.newRows);
      flash(
        `${res.inserted} cliente(s) importada(s)` +
          (res.skipped > 0 ? `, ${res.skipped} já cadastrada(s)` : '') +
          (res.invalid.length > 0 ? `, ${res.invalid.length} inválida(s)` : '') +
          '.',
      );
      setImportPreview(null);
      loadClients(clientDays);
    } catch (err: any) {
      setError(err?.message || 'Erro ao importar clientes');
    } finally {
      setImporting(false);
    }
  }

  function handleExport() {
    if (filteredClients.length === 0) return setError('Nenhuma cliente para exportar');
    const rows: (ClientCsvRow & { id: string })[] = filteredClients.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      email: c.email ?? '',
      birthday: c.birthday,
      status: c.status,
      total_bookings: c.total_bookings,
      registered_at: c.created_at.slice(0, 10),
    }));
    const blob = new Blob([clientsToCsv(rows)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'clientes.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  function lostClientWhatsAppUrl(c: LostClient) {
    const text = `Olá, ${c.customer_name}! Sentimos sua falta no estúdio — sua última visita foi em ${brDate(c.last_date)} (${c.last_service}). Que tal agendar um horário? ${window.location.origin}`;
    return `https://wa.me/55${c.customer_phone}?text=${encodeURIComponent(text)}`;
  }

  // --- financeiro completo (caixa) -------------------------------------------
  async function submitCashMovementForm(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = Math.round(Number(cashMovementForm.amount.replace(',', '.')) * 100);
    if (!cashMovementForm.category.trim()) return setError('Informe a categoria');
    if (!Number.isFinite(amountCents) || amountCents <= 0) return setError('Valor inválido');
    try {
      await saveCashMovement({
        kind: cashMovementForm.kind,
        category: cashMovementForm.category.trim(),
        description: cashMovementForm.description.trim() || undefined,
        amount_cents: amountCents,
        movement_date: cashMovementForm.movement_date || undefined,
        payment_method: cashMovementForm.payment_method,
        professional_id: cashMovementForm.professional_id || undefined,
      });
      setSaiSub('lista');
      setCashMovementForm({
        kind: 'in', category: 'Venda de produto', description: '', amount: '',
        movement_date: '', payment_method: 'cash', professional_id: '',
      });
      flash('Movimentação registrada.');
      loadFinance(cashFrom, cashTo);
    } catch (err: any) {
      setError(err?.message || 'Erro ao registrar movimentação');
    }
  }

  async function removeCashMovement(id: string) {
    if (!window.confirm('Apagar esta movimentação de caixa?')) return;
    try {
      await deleteCashMovement(id);
      flash('Movimentação apagada.');
      loadFinance(cashFrom, cashTo);
    } catch (err: any) {
      setError(err?.message || 'Erro ao apagar movimentação');
    }
  }

  async function toggleCommissionPaid(c: Commission) {
    try {
      await setCommissionPaid(c.id, c.status !== 'paid');
      flash(c.status === 'paid' ? 'Comissão voltou para pendente.' : 'Comissão marcada como paga.');
      loadFinance(cashFrom, cashTo);
    } catch (err: any) {
      setError(err?.message || 'Erro ao atualizar comissão');
    }
  }

  async function submitClosureForm(e: React.FormEvent) {
    e.preventDefault();
    const countedCents = Math.round(Number(closureForm.counted.replace(',', '.')) * 100);
    if (!Number.isFinite(countedCents) || countedCents < 0) return setError('Valor contado inválido');
    try {
      const result = await saveCashClosure({
        start_date: cashFrom,
        end_date: cashTo,
        counted_cents: countedCents,
        note: closureForm.note.trim() || undefined,
      });
      setLastClosure({ expected: result.expected_cents, difference: result.difference_cents });
      setClosureForm({ counted: '', note: '' });
      flash('Fechamento registrado.');
      loadFinance(cashFrom, cashTo);
    } catch (err: any) {
      setError(err?.message || 'Erro ao fechar o caixa');
    }
  }

  function exportCashCSV() {
    const header = 'data;tipo;categoria;descricao;valor;forma_pagamento;profissional\n';
    const lines = cashMovements.map((m) => {
      const value = (m.amount_cents / 100).toFixed(2).replace('.', ',');
      const desc = (m.description || '').replace(/;/g, ',');
      return `${m.movement_date};${m.kind === 'in' ? 'Entrada' : 'Saída'};${m.category};${desc};${value};${m.payment_method};${m.professional_name || ''}`;
    });
    const blob = new Blob([header + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `caixa-${cashFrom}-a-${cashTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const pendingReminders = reminders
    ? [...reminders.confirmacao, ...reminders.amanha, ...reminders.hoje].filter((r) => !r.sent_at).length
    : 0;

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError('');
    setLoggingIn(true);
    try {
      await adminLogin(password);
      setPassword('');
      setAuthed(true);
    } catch {
      setLoginError('Senha incorreta');
    } finally {
      setLoggingIn(false);
    }
  }

  async function handleLogout() {
    await adminLogout().catch(() => {});
    setAuthed(false);
  }

  function flash(message: string) {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 4000);
  }

  async function changeBooking(b: BookingRow, patch: Partial<{ status: string; deposit_status: string; cancel_reason: string }>) {
    try {
      await updateBooking(b.booking_id, patch);
      flash('Agendamento atualizado.');
      loadDay(dayISO);
      loadRange(rangeFrom, rangeTo);
      loadReminders();
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (/check constraint/i.test(msg)) {
        setError('O status "Concluído" ainda não existe no banco — aplique o SQL de db/migrations/2026-12-07-finance-reminders.sql.');
      } else {
        setError(msg || 'Erro ao atualizar');
      }
    }
  }

  function openServiceForm(s?: Service) {
    if (s) {
      const cfg = depositConfigOf(s);
      setEditingService(s);
      setServiceForm({
        name: s.name,
        description: s.description || '',
        price: (s.price_cents / 100).toFixed(2).replace('.', ','),
        duration: String(s.duration_minutes),
        is_active: s.is_active,
        professional_id: s.professional_id || '',
        deposit_type: cfg.deposit_type,
        deposit_percent: String(cfg.deposit_percent),
        deposit_fixed:
          cfg.deposit_fixed_cents != null ? (cfg.deposit_fixed_cents / 100).toFixed(2).replace('.', ',') : '',
        allow_full_payment: cfg.allow_full_payment,
        photo_url: s.photo_url || '',
      });
    } else {
      setEditingService({});
      setServiceForm({
        name: '',
        description: '',
        price: '',
        duration: '',
        is_active: true,
        professional_id: professionals.find((p) => p.active)?.id ?? '',
        deposit_type: 'percent',
        deposit_percent: '50',
        deposit_fixed: '',
        allow_full_payment: false,
        photo_url: '',
      });
    }
  }

  function openProfessionalForm(p?: Professional) {
    if (p) {
      setEditingProfessional(p);
      setLocationMessage('');
      setProfessionalForm({
        name: p.name,
        title: p.title || '',
        active: p.active !== false,
        sort_order: String(p.sort_order ?? ''),
        commission_rate: p.commission_rate_percent === undefined || p.commission_rate_percent === null
          ? ''
          : String(p.commission_rate_percent).replace('.', ','),
        whatsapp: p.whatsapp ? maskPhone(p.whatsapp) : '',
        address: p.address || '',
        maps_url: p.maps_url || '',
        latitude: p.latitude === undefined || p.latitude === null ? '' : String(p.latitude),
        longitude: p.longitude === undefined || p.longitude === null ? '' : String(p.longitude),
      });
    } else {
      setEditingProfessional({});
      setLocationMessage('');
      setProfessionalForm({ name: '', title: '', active: true, sort_order: '', commission_rate: '', whatsapp: '', address: '', maps_url: '', latitude: '', longitude: '' });
    }
  }

  /** Captura a localização exata pelo celular/navegador (pede permissão),
      monta o link do Google Maps com o ponto e sugere o endereço pela
      geocodificação reversa (Nominatim, gratuito, sem chave). O `apply`
      mescla o ponto/endereço no formulário informado (profissional ou modal
      de localização) — veja mergeLocationPatch. */
  async function captureLocationInto(
    apply: (patch: LocationPatch) => void,
    setMessage: (msg: string) => void,
  ) {
    if (!('geolocation' in navigator)) {
      setMessage('Este navegador não tem localização — digite o endereço e o link do Google Maps à mão.');
      return;
    }
    setLocating(true);
    setMessage('Pedindo a localização do celular…');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
        apply({ latitude: String(lat), longitude: String(lng), maps_url: mapsUrl });
        setMessage(`Ponto capturado: ${lat}, ${lng}. Buscando o endereço…`);
        try {
          const resp = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=pt-BR`,
          );
          const data = await resp.json();
          const a = data?.address || {};
          const street = [a.road, a.house_number].filter(Boolean).join(', ');
          const area = a.suburb || a.neighbourhood || a.district || '';
          const city = a.city || a.town || a.village || a.municipality || '';
          const state = a.state || '';
          const suggested = [street, area, city ? `${city} (${state})` : state].filter(Boolean).join(' — ');
          if (suggested) {
            apply({ address: suggested });
            setMessage(`Ponto capturado: ${lat}, ${lng}. Endereço sugerido — confira antes de salvar.`);
          } else {
            setMessage(`Ponto capturado: ${lat}, ${lng}. Não consegui descobrir o endereço — digite à mão.`);
          }
        } catch {
          setMessage(`Ponto capturado: ${lat}, ${lng}. Não consegui descobrir o endereço — digite à mão.`);
        } finally {
          setLocating(false);
        }
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setMessage(
            'Permissão negada — o navegador não pode ver onde você está. Para liberar: toque no cadeado ao lado do endereço do site e ative "Localização" (no iPhone, também em Ajustes do celular > navegador > Localização). Depois toque no botão de novo.',
          );
        } else if (err.code === err.TIMEOUT) {
          setMessage('Demorou demais para achar a localização — tente de novo num lugar com sinal melhor.');
        } else {
          setMessage('Não consegui achar a localização agora — tente de novo ou digite o endereço à mão.');
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  }

  /** Abre o modal "📍 Localização" com os dados da primeira profissional
      ativa (o estúdio). Sem profissional cadastrada, avisa. */
  function openLocationPage() {
    const p = professionals.find((x) => x.active) ?? professionals[0];
    if (!p) return setError('Cadastre uma profissional primeiro.');
    setLocationProfessionalId(p.id);
    setLocationProfessionalName(p.name);
    setLocationForm({
      address: p.address || '',
      maps_url: p.maps_url || '',
      latitude: p.latitude === undefined || p.latitude === null ? '' : String(p.latitude),
      longitude: p.longitude === undefined || p.longitude === null ? '' : String(p.longitude),
    });
    setLocationPageMessage('');
    setLocationPageOpen(true);
  }

  async function submitLocationPage(e: React.FormEvent) {
    e.preventDefault();
    if (!locationProfessionalId) return setError('Cadastre uma profissional primeiro.');
    const address = locationForm.address.trim();
    const mapsUrl = locationForm.maps_url.trim();
    const latitude = locationForm.latitude.trim() ? Number(locationForm.latitude.trim()) : undefined;
    const longitude = locationForm.longitude.trim() ? Number(locationForm.longitude.trim()) : undefined;
    if (address.length > 200) return setError('Endereço muito longo (máximo 200 caracteres)');
    if (mapsUrl && !/^https?:\/\//i.test(mapsUrl)) {
      return setError('Link do Google Maps inválido — tem que começar com http:// ou https://');
    }
    if (latitude !== undefined && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) {
      return setError('Latitude inválida (-90 a 90)');
    }
    if (longitude !== undefined && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
      return setError('Longitude inválida (-180 a 180)');
    }
    if ((address || mapsUrl || latitude !== undefined || longitude !== undefined) && !locationAvailable) {
      return setError('Localização ainda não liberada — aplique o SQL de db/migrations/2026-12-08-localizacao-profissional.sql primeiro.');
    }
    try {
      await saveProfessional({
        id: locationProfessionalId,
        address: address || null,
        maps_url: mapsUrl || null,
        latitude: latitude ?? null,
        longitude: longitude ?? null,
      });
      setLocationPageOpen(false);
      flash('Localização salva.');
      loadProfessionals();
    } catch (err: any) {
      setError(err?.message || 'Erro ao salvar localização');
    }
  }

  async function submitProfessionalForm(e: React.FormEvent) {
    e.preventDefault();
    if (!professionalForm.name.trim()) return setError('Informe o nome da profissional');
    const sortOrder = professionalForm.sort_order.trim()
      ? Number(professionalForm.sort_order)
      : undefined;
    if (sortOrder !== undefined && (!Number.isInteger(sortOrder) || sortOrder < 0)) {
      return setError('Ordem inválida');
    }
    const rate = professionalForm.commission_rate.trim()
      ? Number(professionalForm.commission_rate.replace(',', '.'))
      : undefined;
    if (rate !== undefined && (!Number.isFinite(rate) || rate < 0 || rate > 100)) {
      return setError('Taxa de comissão inválida (0 a 100%)');
    }
    const whatsappDigits = professionalForm.whatsapp.replace(/\D/g, '');
    if (whatsappDigits && (whatsappDigits.length < 10 || whatsappDigits.length > 11)) {
      return setError('WhatsApp inválido — use DDD + número');
    }
    // Localização exata do estúdio.
    const address = professionalForm.address.trim();
    const mapsUrl = professionalForm.maps_url.trim();
    const latitude = professionalForm.latitude.trim() ? Number(professionalForm.latitude.trim()) : undefined;
    const longitude = professionalForm.longitude.trim() ? Number(professionalForm.longitude.trim()) : undefined;
    if (address.length > 200) return setError('Endereço muito longo (máximo 200 caracteres)');
    if (mapsUrl && !/^https?:\/\//i.test(mapsUrl)) {
      return setError('Link do Google Maps inválido — tem que começar com http:// ou https://');
    }
    if (latitude !== undefined && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) {
      return setError('Latitude inválida (-90 a 90)');
    }
    if (longitude !== undefined && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
      return setError('Longitude inválida (-180 a 180)');
    }
    if ((address || mapsUrl || latitude !== undefined || longitude !== undefined) && !locationAvailable) {
      return setError('Localização ainda não liberada — aplique o SQL de db/migrations/2026-12-08-localizacao-profissional.sql primeiro.');
    }
    try {
      await saveProfessional({
        id: editingProfessional?.id,
        name: professionalForm.name.trim(),
        title: professionalForm.title.trim() || null,
        active: professionalForm.active,
        sort_order: sortOrder ?? editingProfessional?.sort_order ?? 99,
        commission_rate_percent: rate,
        whatsapp: whatsappDigits || null,
        address: address || null,
        maps_url: mapsUrl || null,
        latitude: latitude ?? null,
        longitude: longitude ?? null,
      });
      setEditingProfessional(null);
      flash('Profissional salva.');
      loadProfessionals();
      loadServices();
    } catch (err: any) {
      setError(err?.message || 'Erro ao salvar profissional');
    }
  }

  /** Reduz a foto escolhida no navegador antes de enviar: no máximo 800px
      de largura, JPEG ~0,75 — fica em torno de 100–150 KB. Sem reduzir, a
      foto do celular (3–5 MB) viraria 4–6,7 MB em base64 e bateria no teto
      de 4,5 MB por requisição da Vercel. Devolve o data URL pronto. */
  function resizeServicePhoto(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Não consegui ler essa foto.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Arquivo inválido — escolha uma foto.'));
        img.onload = () => {
          const scale = Math.min(1, 800 / img.naturalWidth);
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject(new Error('Este navegador não consegue processar a foto.'));
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
          if (dataUrl.length > 300_000) {
            return reject(new Error('Foto muito grande mesmo após reduzir — tente uma foto menor.'));
          }
          resolve(dataUrl);
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  async function submitServiceForm(e: React.FormEvent) {
    e.preventDefault();
    const priceCents = Math.round(Number(serviceForm.price.replace(',', '.')) * 100);
    const duration = Number(serviceForm.duration);
    if (!serviceForm.name.trim()) return setError('Informe o nome do serviço');
    if (!Number.isFinite(priceCents) || priceCents <= 0) return setError('Preço inválido');
    if (!Number.isInteger(duration) || duration <= 0) return setError('Duração inválida');
    // Sinal configurável (só quando o SQL de depósito foi aplicado).
    let deposit: {
      deposit_type: 'percent' | 'fixed';
      deposit_percent: number;
      deposit_fixed_cents: number | null;
      allow_full_payment: boolean;
    } | undefined;
    if (depositConfigAvailable) {
      const percent = Number(serviceForm.deposit_percent);
      if (serviceForm.deposit_type === 'percent' && (!Number.isInteger(percent) || percent < 1 || percent > 100)) {
        return setError('Percentual do sinal inválido (1 a 100)');
      }
      const fixedCents = serviceForm.deposit_fixed.trim()
        ? Math.round(Number(serviceForm.deposit_fixed.replace(',', '.')) * 100)
        : null;
      if (serviceForm.deposit_type === 'fixed' && (!Number.isFinite(fixedCents) || !fixedCents || fixedCents <= 0)) {
        return setError('Valor fixo do sinal inválido');
      }
      deposit = {
        deposit_type: serviceForm.deposit_type,
        deposit_percent: serviceForm.deposit_type === 'percent' ? percent : 50,
        deposit_fixed_cents: serviceForm.deposit_type === 'fixed' ? fixedCents : null,
        allow_full_payment: serviceForm.allow_full_payment,
      };
    }
    try {
      await saveService({
        id: editingService?.id,
        name: serviceForm.name.trim(),
        description: serviceForm.description.trim() || null,
        price_cents: priceCents,
        duration_minutes: duration,
        is_active: serviceForm.is_active,
        sort_order: editingService?.sort_order ?? 99,
        professional_id: serviceForm.professional_id || undefined,
        ...(deposit ?? {}),
        // Foto — só vai quando a coluna existe; sem foto, manda null (que
        // remove a foto que estiver salva). Sem o SQL, o campo nem aparece.
        ...(photoAvailable ? { photo_url: serviceForm.photo_url.trim() || null } : {}),
      });
      setEditingService(null);
      flash('Serviço salvo.');
      loadServices();
    } catch (err: any) {
      setError(err?.message || 'Erro ao salvar serviço');
    }
  }

  async function submitHours() {
    try {
      await saveBusinessHours(hours);
      flash('Horários salvos.');
    } catch (err: any) {
      setError(err?.message || 'Erro ao salvar horários');
    }
  }

  // Predicados de pagamento — declarados AQUI, antes do bloco financeiro:
  // o financeiro usa isPaid() e o repasse usa isPaid()/isRefunded()/feeOf().
  // São `const` (não são içadas): se ficassem depois do primeiro uso, o
  // render quebraria com "Cannot access 'isPaid' before initialization" e
  // a página ficaria em branco assim que o período trouxesse agendamentos.
  const isRefunded = (b: BookingRow) => b.deposit_status === 'refunded';
  const isPaid = (b: BookingRow) => b.deposit_status === 'paid';
  const feeOf = (b: BookingRow) => b.fee_amount_cents ?? 0;

  // O período ainda está carregando (ou nunca carregou) — KPIs e gráficos
  // mostram "Carregando…" até os dados chegarem, nunca um valor parcial.
  const rangeLoading = loadingRange || !rangeLoaded;

  // --- financeiro do período --------------------------------------------------
  // Faturamento = soma do preço dos serviços CONCLUÍDOS. Sinais recebidos =
  // valores pagos no período (sinal ou integral). A receber no estúdio =
  // preço − valor pago dos concluídos (zero quando o pagamento foi integral).
  const completedBookings = rangeBookings.filter((b) => b.status === 'completed');
  const faturamentoCents = completedBookings.reduce((sum, b) => sum + priceOf(b), 0);
  const sinaisRecebidosCents = rangeBookings
    .filter((b) => isPaid(b))
    .reduce((sum, b) => sum + b.deposit_amount_cents, 0);
  const aReceberCents = completedBookings.reduce(
    (sum, b) => sum + (priceOf(b) - b.deposit_amount_cents),
    0,
  );
  const ticketMedioCents = completedBookings.length
    ? Math.round(faturamentoCents / completedBookings.length)
    : 0;
  const countByStatus = (status: string) => rangeBookings.filter((b) => b.status === status).length;

  // Série do gráfico: faturamento por dia (ou por mês, se o período for longo).
  const chartData = (() => {
    const spanDays =
      rangeFrom && rangeTo
        ? Math.round((new Date(rangeTo).getTime() - new Date(rangeFrom).getTime()) / 86400000) + 1
        : 0;
    const byMonth = spanDays > 31;
    const map = new Map<string, number>();
    for (const b of completedBookings) {
      const key = byMonth ? b.booking_date.slice(0, 7) : b.booking_date;
      map.set(key, (map.get(key) ?? 0) + priceOf(b));
    }
    return [...map.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, value]) => ({
        key,
        label: byMonth ? `${key.slice(5, 7)}/${key.slice(2, 4)}` : key.slice(8, 10),
        value,
      }));
  })();
  const chartMax = chartData.reduce((m, d) => Math.max(m, d.value), 0);

  // Ranking de serviços mais agendados (só concluídos contam faturamento).
  const serviceRanking = (() => {
    const map = new Map<string, { count: number; revenue: number }>();
    for (const b of completedBookings) {
      const entry = map.get(b.service_name) ?? { count: 0, revenue: 0 };
      entry.count += 1;
      entry.revenue += priceOf(b);
      map.set(b.service_name, entry);
    }
    return [...map.entries()]
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.count - a.count || b.revenue - a.revenue);
  })();

  // Repasse (Parte 6): o sinal entra na conta do administrador e precisa ser
  // repassado à Rafinha. "Estornado" é derivado de deposit_status='refunded'
  // (sinal devolvido ao cliente) e sai do total a repassar.
  // (isPaid/isRefunded/feeOf estão declarados antes do bloco financeiro.)
  const approvedPayments = rangeBookings.filter((b) => isPaid(b) || isRefunded(b));
  const toPayoutCents = approvedPayments
    .filter((b) => isPaid(b) && (b.payout_status ?? 'a_repassar') === 'a_repassar')
    .reduce((sum, b) => sum + b.deposit_amount_cents, 0);
  const paidOutCents = approvedPayments
    .filter((b) => isPaid(b) && b.payout_status === 'repassado')
    .reduce((sum, b) => sum + b.deposit_amount_cents, 0);
  const totalFeesCents = approvedPayments
    .filter((b) => isPaid(b))
    .reduce((sum, b) => sum + feeOf(b), 0);
  const totalRefundsCents = approvedPayments
    .filter((b) => isRefunded(b))
    .reduce((sum, b) => sum + b.deposit_amount_cents + feeOf(b), 0);
  const pendingCount = rangeBookings.filter((b) => b.status === 'pending').length;
  const confirmedCount = countByStatus('confirmed');

  async function handleMarkPayout(bookingId: string, passed: boolean) {
    setPayoutError('');
    setPayoutSaving(bookingId);
    try {
      await markPayout(bookingId, passed);
      await loadRange(rangeFrom, rangeTo);
    } catch (err: any) {
      setPayoutError(
        'Não foi possível marcar o repasse. Se as colunas de repasse ainda não foram criadas no banco, aplique o SQL de db/migrations/2026-12-07-payout.sql primeiro.',
      );
    } finally {
      setPayoutSaving('');
    }
  }

  /** Abre o WhatsApp com a mensagem pronta e registra o envio. */
  async function sendReminder(item: ReminderItem) {
    const firstName = item.customer_name.split(' ')[0];
    // Endereço do estúdio da profissional do agendamento (banco); sem ele,
    // o modelo usa o endereço fixo de src/config/brand.ts.
    const professionalAddress = professionals.find((p) => p.id === item.professional_id)?.address;
    const message = fillReminderTemplate(item.kind as ReminderKind, {
      nome: firstName,
      servico: item.service_name,
      data: brDate(item.booking_date),
      hora: item.start_time,
      endereco: professionalAddress || undefined,
    });
    window.open(whatsappReminderUrl(item.customer_phone, message), '_blank');
    setReminderSending(`${item.booking_id}:${item.kind}`);
    try {
      await markReminderSent(item.booking_id, item.kind);
      await loadReminders();
    } catch {
      setError('O WhatsApp abriu, mas o envio não foi registrado — aplique o SQL de db/migrations/2026-12-07-finance-reminders.sql para marcar como enviado.');
    } finally {
      setReminderSending('');
    }
  }

  /** Exporta o período em CSV (abre o download no navegador). */
  function exportCsv() {
    const esc = (v: string | number) => `"${String(v).split('"').join('""')}"`;
    const header = ['Data', 'Cliente', 'Telefone', 'Serviço', 'Status', 'Preço (R$)', 'Sinal (R$)', 'Taxa (R$)', 'Total pago (R$)', 'Repasse'];
    const lines = rangeBookings.map((b) => {
      const fee = feeOf(b);
      const repasse = isRefunded(b)
        ? 'Estornado'
        : b.payout_status === 'repassado'
          ? 'Repassado'
          : 'A repassar';
      return [
        brDate(b.booking_date),
        b.customer_name,
        b.customer_phone,
        b.service_name,
        STATUS_LABEL[b.status]?.label ?? b.status,
        (priceOf(b) / 100).toFixed(2).replace('.', ','),
        (b.deposit_amount_cents / 100).toFixed(2).replace('.', ','),
        (fee / 100).toFixed(2).replace('.', ','),
        isPaid(b) ? ((b.deposit_amount_cents + fee) / 100).toFixed(2).replace('.', ',') : '0,00',
        repasse,
      ].map(esc).join(';');
    });
    const csv = [header.map(esc).join(';'), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `financeiro-${rangeFrom}-a-${rangeTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // --- login ------------------------------------------------------------------
  if (authed === null) {
    return (
      <div className="min-h-screen">
        <Header wide />
        <main className="max-w-md mx-auto px-4 py-10 text-center text-stone-500">Carregando...</main>
      </div>
    );
  }

  if (!authed) {
    return (
      <div className="min-h-screen">
        <Header wide />
        <main className="max-w-sm mx-auto px-4 py-10">
          <h1 className="font-display text-2xl font-semibold text-stone-900 text-center">
            Área da administradora
          </h1>
          <p className="text-sm text-stone-500 text-center mt-1">
            Digite a senha do painel para ver a agenda.
          </p>
          <form onSubmit={handleLogin} className="admin-card p-5 mt-6">
            <label className="block">
              <span className="admin-label">Senha</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Sua senha"
                autoComplete="current-password"
                className="mt-1 admin-input"
              />
            </label>
            {loginError && <p className="text-sm text-red-600 mt-2">{loginError}</p>}
            <button
              type="submit"
              disabled={loggingIn}
              className="w-full mt-4 admin-btn-primary"
            >
              {loggingIn ? 'Entrando...' : 'Entrar'}
            </button>
          </form>
      </main>
      </div>
    );
  }

  // --- painel -----------------------------------------------------------------
  const navTitle =
    [...NAV_MAIN, ...NAV_OUTROS].find(([key]) => key === nav)?.[1] ?? 'Painel';
  // Serviços visíveis na lista (sub-aba + busca do topo).
  const visibleServices = services.filter(
    (s) =>
      (svcFilter === 'ativos' ? s.is_active : svcFilter === 'inativos' ? !s.is_active : true) &&
      (svcProfessional === '' || s.professional_id === svcProfessional) &&
      (serviceSearch.trim() === '' ||
        s.name.toLowerCase().includes(serviceSearch.trim().toLowerCase())),
  );
  // Agendamentos do dia com os filtros da visão diária (profissional + serviço).
  const dayList = (professionalFilter
    ? dayBookings.filter((b) => b.professional_id === professionalFilter)
    : dayBookings
  ).filter((b) => !dayServiceFilter || b.service_id === dayServiceFilter);
  // Colunas da grade horária: uma por profissional (ou "Geral" quando não há).
  const gridCols = professionalFilter
    ? professionals.filter((p) => p.id === professionalFilter)
    : professionals.length > 0
      ? professionals
      : [{ id: '', name: 'Geral' } as Professional];
  // Horas passadas de hoje ficam em rosa claro listrado na grade.
  const isTodayCal = dayISO === isoOf(new Date());
  const nowHour = new Date().getHours();
  return (
    <div className="admin-shell min-h-screen lg:flex bg-white">
      {/* Menu lateral — igual ao da Agenda Ágil: fixo, itens em maiúsculas,
          "Outros" separado no fim. No celular desliza por cima. */}
      {menuOpen && (
        <button
          aria-hidden
          tabIndex={-1}
          onClick={() => setMenuOpen(false)}
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
        />
      )}
      <aside
        className={`fixed lg:sticky top-0 z-50 lg:z-30 h-screen w-64 shrink-0 bg-white border-r border-stone-200 flex flex-col transition-transform lg:translate-x-0 ${
          menuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-4 pt-5 pb-3 border-b border-stone-100">
          <p className="font-display text-lg font-semibold text-stone-900 leading-tight">{BRAND.name}</p>
          <p className="text-xs text-stone-500 mt-0.5">Painel da agenda</p>
        </div>
        <nav className="flex-1 overflow-y-auto px-2 py-3">
          {NAV_MAIN.map(([key, label]) => (
            <button
              key={key}
              onClick={() => goNav(key)}
              className={`flex items-center w-full text-left px-3 py-3 rounded-[9px] text-[13px] font-semibold ${
                nav === key ? 'bg-stone-100 text-stone-900' : 'text-stone-500 hover:bg-stone-50'
              }`}
            >
              <span className="shrink-0 mr-2 opacity-80">
                <NavIcon name={key} />
              </span>
              <span className="flex-1 min-w-0 truncate">{label}</span>
              <span className="flex items-center gap-1 shrink-0 ml-1">
                {key === 'calendario' && pendingReminders > 0 && (
                  <span className="inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full bg-red-600 text-white text-[11px] font-bold">
                    {pendingReminders}
                  </span>
                )}
                {key === 'whatsapp' && (
                  <span className="text-[10px] font-bold admin-badge bg-amber-100 text-amber-800 px-1.5 normal-case tracking-normal">
                    manual
                  </span>
                )}
                {SUBMENU_KEYS.has(key) && <span className="text-stone-400 font-normal">›</span>}
              </span>
            </button>
          ))}
          <p className="px-3 pt-4 pb-1 text-[11px] font-bold uppercase tracking-wider text-stone-400">
            Outros
          </p>
          {NAV_OUTROS.map(([key, label]) => (
            <button
              key={key}
              onClick={() => goNav(key)}
              className={`flex items-center w-full text-left px-3 py-3 rounded-[9px] text-[13px] font-semibold ${
                nav === key ? 'bg-stone-100 text-stone-900' : 'text-stone-500 hover:bg-stone-50'
              }`}
            >
              <span className="shrink-0 mr-2 opacity-80">
                <NavIcon name={key} />
              </span>
              <span className="flex-1 min-w-0 truncate">{label}</span>
            </button>
          ))}
          <a
            href={SUPPORT_WHATSAPP_URL}
            target="_blank"
            rel="noreferrer"
            className="block w-full text-left px-3 py-3 rounded-[9px] text-[13px] font-semibold text-stone-600 hover:bg-stone-100"
          >
            Suporte no WhatsApp
          </a>
          <button
            onClick={handleLogout}
            className="block w-full text-left px-3 py-3 rounded-[9px] text-[13px] font-semibold text-stone-600 hover:bg-stone-100"
          >
            Sair
          </button>
        </nav>
      </aside>

      <div className="flex-1 min-w-0">
        {/* Topo: busca, sino, Folga Rápida e "+ Novo agendamento". */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-stone-200 px-4 py-3">
          <div className="flex items-center gap-2 max-w-6xl mx-auto">
            <button
              onClick={() => setMenuOpen(true)}
              aria-label="Abrir menu"
              className="lg:hidden w-9 h-9 shrink-0 rounded-full bg-white border border-stone-300 text-stone-700 font-bold"
            >
              ☰
            </button>
            <form onSubmit={handleTopSearch} className="flex-1 min-w-0 relative">
              <span aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 text-sm">
                🔍
              </span>
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar cliente, profissional ou serviço"
                className="w-full rounded-lg border border-[#CECFD8] bg-white pl-9 pr-4 py-2 text-sm outline-none focus:border-gold-500"
              />
            </form>
            <button
              onClick={() => goNav('calendario')}
              aria-label="Lembretes pendentes"
              className="relative w-9 h-9 shrink-0 rounded-full bg-white border border-stone-300 text-stone-700"
            >
              🔔
              {pendingReminders > 0 && (
                <span className="absolute -top-1 -right-1 inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full bg-red-600 text-white text-[11px] font-bold">
                  {pendingReminders}
                </span>
              )}
            </button>
            <div className="relative shrink-0">
              <button
                onClick={() => setFolgaOpen((v) => !v)}
                aria-expanded={folgaOpen}
                className="admin-btn-secondary px-3 py-2 whitespace-nowrap hidden sm:inline-flex"
              >
                Folga Rápida ▾
              </button>
              {folgaOpen && (
                <>
                  <button aria-hidden tabIndex={-1} onClick={() => setFolgaOpen(false)} className="fixed inset-0 z-40 cursor-default" />
                  <div className="absolute right-0 z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-stone-200 bg-white p-4 shadow-lg">
                    <p className="font-semibold text-stone-900 text-sm">Folga rápida</p>
                    <label className="block text-xs text-stone-500 mt-3 mb-1">Dia da folga</label>
                    <input
                      type="date"
                      value={folgaDate}
                      onChange={(e) => setFolgaDate(e.target.value)}
                      className="admin-input py-2"
                    />
                    <p className="text-xs text-stone-600 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mt-3">
                      A folga de um dia só ainda não fecha a agenda sozinha — cancele os
                      agendamentos do dia no Calendário e avise as clientes no WhatsApp.
                      O bloqueio automático de datas vem na próxima versão.
                    </p>
                    <button
                      onClick={() => {
                        setFolgaOpen(false);
                        if (folgaDate) {
                          setDayISO(folgaDate);
                          loadDay(folgaDate);
                        }
                        goNav('calendario');
                      }}
                      className="mt-3 w-full admin-btn-primary"
                    >
                      Ver agendamentos do dia
                    </button>
                  </div>
                </>
              )}
            </div>
            <button
              onClick={openDrawer}
              className="shrink-0 admin-btn-primary whitespace-nowrap"
            >
              <span className="sm:hidden">+ Novo</span>
              <span className="hidden sm:inline">+ Novo agendamento</span>
            </button>
          </div>
        </header>

        <main className="max-w-3xl lg:max-w-5xl xl:max-w-6xl mx-auto px-4 py-6 pb-28 lg:pb-16">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h1 className="font-display text-2xl font-semibold text-stone-900">{navTitle}</h1>
              <p className="text-sm text-stone-500 mt-0.5">{NAV_SUBTITLES[nav]}</p>
            </div>
            <button onClick={reloadAll} className="text-sm font-semibold text-gold-700">
              ↻ Atualizar
            </button>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl px-4 py-3 mt-4">
              {error}
            </div>
          )}
          {notice && (
            <div className="bg-green-50 border border-green-200 text-green-700 text-sm rounded-xl px-4 py-3 mt-4">
              {notice}
            </div>
          )}

        {/* CALENDÁRIO */}
        {nav === 'calendario' && (
          <section className="mt-5">
            <SubTabs
              items={[['diario', 'Diário'], ['semanal', 'Semanal'], ['mensal', 'Mensal'], ['lista', 'Lista']]}
              value={calView}
              onChange={(v) => setCalView(v as typeof calView)}
            />
            {calView === 'diario' && (
              <>
            {/* RESUMO DO DIA — painel estilo Agenda Ágil: o dia num relance */}
            {!loadingDay && (
              <div className="mb-5">
                <p className="text-xs font-semibold uppercase tracking-wide text-stone-400 mb-2">
                  Resumo — {formatDateLong(dayISO)}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  {(() => {
                    const list = professionalFilter
                      ? dayBookings.filter((b) => b.professional_id === professionalFilter)
                      : dayBookings;
                    const confirmed = list.filter((b) => b.status === 'confirmed' || b.status === 'completed').length;
                    const waiting = list.filter((b) => b.status === 'pending').length;
                    const toReceive = list
                      .filter((b) => b.status === 'confirmed')
                      .reduce((sum, b) => sum + (priceOf(b) - b.deposit_amount_cents), 0);
                    return (
                      <>
                        <div className="admin-card p-4 text-center">
                          <p className="text-xs text-stone-500">Atendimentos</p>
                          <p className="font-display font-semibold text-2xl text-gold-700">{list.length}</p>
                        </div>
                        <div className="admin-card p-4 text-center">
                          <p className="text-xs text-stone-500">Confirmados</p>
                          <p className="font-display font-semibold text-2xl text-green-700">{confirmed}</p>
                        </div>
                        <div className="admin-card p-4 text-center">
                          <p className="text-xs text-stone-500">Aguardando sinal</p>
                          <p className="font-display font-semibold text-2xl text-amber-700">{waiting}</p>
                        </div>
                        <div className="admin-card p-4 text-center">
                          <p className="text-xs text-stone-500">A receber no estúdio</p>
                          <p className="font-display font-semibold text-2xl text-gold-700">{brl(toReceive)}</p>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* LEMBRETES */}
            <h2 className="font-semibold text-stone-900">Lembretes — WhatsApp</h2>
            <p className="text-xs text-stone-500 mt-0.5 mb-3">
              Envio manual: o botão abre o WhatsApp com a mensagem pronta. Depois de tocar,
              o lembrete é marcado como enviado para não repetir.
            </p>
            {reminders ? (
              <div className="space-y-4">
                {(
                  [
                    ['confirmacao', 'Confirmar agendamento', 'Pagamento recém-aprovado — confirme com a cliente.'],
                    ['amanha', 'Lembrar amanhã', 'Agendamentos confirmados de amanhã.'],
                    ['hoje', 'Confirmar hoje', 'Agendamentos de hoje, até 3h antes do horário.'],
                  ] as [keyof RemindersResponse, string, string][]
                ).map(([kind, title, subtitle]) => {
                  const items = reminders[kind];
                  return (
                    <div key={kind}>
                      <p className="text-sm font-semibold text-stone-800">
                        {title}{' '}
                        <span className="text-xs font-normal text-stone-500">
                          ({items.filter((i) => !i.sent_at).length} pendente(s))
                        </span>
                      </p>
                      <p className="text-xs text-stone-500 mb-2">{subtitle}</p>
                      {items.length === 0 ? (
                        <p className="text-sm text-stone-400">Nada por aqui.</p>
                      ) : (
                        <div className="space-y-2">
                          {items.map((item) => (
                            <div
                              key={`${item.booking_id}:${kind}`}
                              className="admin-card px-4 py-3 text-sm"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="font-semibold text-stone-900">{item.customer_name}</p>
                                  <p className="text-stone-600">
                                    {`${item.service_name}${item.professional_name ? ` com ${item.professional_name}` : ''} • ${brDate(item.booking_date)} às ${item.start_time}`}
                                  </p>
                                  {item.reminders_consent !== true && (
                                    <p className="text-xs text-amber-700 mt-1">
                                      Sem consentimento registrado para lembretes
                                    </p>
                                  )}
                                </div>
                                {item.sent_at ? (
                                  <span className="text-xs font-semibold text-green-700 shrink-0">
                                    ✓ Enviado às {item.sent_at.slice(11, 16)}
                                  </span>
                                ) : (
                                  <button
                                    onClick={() => sendReminder(item)}
                                    disabled={reminderSending === `${item.booking_id}:${kind}`}
                                    className="text-xs font-semibold bg-green-600 text-white rounded-md px-3 py-1.5 shrink-0 disabled:opacity-60"
                                  >
                                    {reminderSending === `${item.booking_id}:${kind}` ? 'Enviando...' : 'Enviar no WhatsApp'}
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-stone-500">Não foi possível carregar os lembretes.</p>
            )}

            <div className="flex flex-wrap items-center gap-2 mt-6 mb-2">
              <button
                type="button"
                aria-label="Dia anterior"
                onClick={() => {
                  const d = new Date(`${dayISO}T12:00:00`);
                  d.setDate(d.getDate() - 1);
                  const iso = isoOf(d);
                  setDayISO(iso);
                  loadDay(iso);
                }}
                className="admin-btn-secondary px-3"
              >
                ‹
              </button>
              <button
                type="button"
                onClick={() => {
                  const iso = isoOf(new Date());
                  setDayISO(iso);
                  loadDay(iso);
                }}
                className="admin-btn-secondary px-3"
              >
                Hoje
              </button>
              <button
                type="button"
                aria-label="Próximo dia"
                onClick={() => {
                  const d = new Date(`${dayISO}T12:00:00`);
                  d.setDate(d.getDate() + 1);
                  const iso = isoOf(d);
                  setDayISO(iso);
                  loadDay(iso);
                }}
                className="admin-btn-secondary px-3"
              >
                ›
              </button>
              <input
                type="date"
                value={dayISO}
                aria-label="Dia"
                onChange={(e) => {
                  setDayISO(e.target.value);
                  loadDay(e.target.value);
                }}
                className="admin-input w-auto"
              />
              {professionals.length > 1 && (
                <select
                  value={professionalFilter}
                  aria-label="Profissional"
                  onChange={(e) => setProfessionalFilter(e.target.value)}
                  className="admin-input w-auto"
                >
                  <option value="">Todas as profissionais</option>
                  {professionals.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
              <select
                value={dayServiceFilter}
                aria-label="Serviço"
                onChange={(e) => setDayServiceFilter(e.target.value)}
                className="admin-input w-auto"
              >
                <option value="">Todos os serviços</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <h2 className="font-semibold text-stone-900 mb-3">{formatDateLong(dayISO)}</h2>
            {loadingDay && <p className="text-sm text-stone-500">Carregando...</p>}
            {!loadingDay && (
              <div className="admin-card overflow-x-auto mb-4">
                <div className="min-w-[560px]">
                  <div className="flex border-b border-stone-200">
                    <div className="w-12 shrink-0" />
                    {gridCols.map((col) => (
                      <div key={col.id || 'geral'} className="flex-1 min-w-0 px-2 py-2 flex items-center gap-2 border-l border-stone-100">
                        <span className="w-7 h-7 shrink-0 rounded-full bg-gold-100 text-gold-800 text-[11px] font-bold flex items-center justify-center">
                          {initialsOf(col.name)}
                        </span>
                        <span className="text-[11px] font-bold uppercase tracking-wide text-stone-700 truncate">{col.name}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex">
                    <div className="w-12 shrink-0">
                      {CAL_HOURS.map((h) => (
                        <div key={h} className="h-14 flex items-start justify-end pr-2">
                          <span className="text-[11px] text-stone-400 -mt-2">{String(h).padStart(2, '0')}:00</span>
                        </div>
                      ))}
                    </div>
                    {gridCols.map((col) => {
                      const colBookings = col.id ? dayList.filter((b) => b.professional_id === col.id) : dayList;
                      return (
                        <div key={col.id || 'geral'} className="flex-1 min-w-0 relative border-l border-stone-100">
                          {CAL_HOURS.map((h) => (
                            <div
                              key={h}
                              className={`h-14 border-t border-stone-100 ${isTodayCal && h < nowHour ? 'admin-cal-off' : ''}`}
                            />
                          ))}
                          {colBookings.map((b) => {
                            const st = STATUS_LABEL[b.status] ?? STATUS_LABEL.pending;
                            const startMin =
                              Number(b.start_time.slice(0, 2)) * 60 + Number(b.start_time.slice(3, 5));
                            const endMin =
                              Number(b.end_time.slice(0, 2)) * 60 + Number(b.end_time.slice(3, 5));
                            const top = Math.max(0, ((startMin - 480) / 60) * 56);
                            const height = Math.max(30, ((endMin - startMin) / 60) * 56 - 3);
                            return (
                              <div
                                key={b.booking_id}
                                title={`${b.start_time.slice(0, 5)} – ${b.end_time.slice(0, 5)} • ${b.service_name} • ${b.customer_name}`}
                                className={`absolute left-1 right-1 rounded-md px-2 py-1 overflow-hidden text-xs ${st.cls}`}
                                style={{ top, height }}
                              >
                                <p className="font-bold leading-tight truncate">
                                  {b.start_time.slice(0, 5)} — {b.service_name}
                                </p>
                                <p className="leading-tight truncate opacity-80">{b.customer_name}</p>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
            {!loadingDay && dayList.length === 0 && (
              <p className="text-sm text-stone-500">
                {professionalFilter
                  ? 'Nenhum agendamento desta profissional neste dia.'
                  : dayServiceFilter
                    ? 'Nenhum agendamento deste serviço neste dia.'
                    : 'Nenhum agendamento neste dia.'}
              </p>
            )}
            <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0">
              {dayList.map((b) => {
                const st = STATUS_LABEL[b.status] ?? STATUS_LABEL.pending;
                return (
                  <div key={b.booking_id} className="admin-card p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-display text-lg font-semibold text-gold-700 leading-tight">
                          {b.start_time} – {b.end_time}
                        </p>
                        <p className="font-semibold text-stone-900 mt-0.5">{b.service_name}</p>
                        {b.professional_name && (
                          <p className="text-sm text-stone-500">com {b.professional_name}</p>
                        )}
                        <p className="text-sm text-stone-600 mt-0.5">
                          {b.customer_name} • {b.customer_phone}
                        </p>
                        <p className="text-sm text-stone-500">
                          Sinal {brl(b.deposit_amount_cents)} —{' '}
                          {b.deposit_status === 'paid' ? (
                            <strong className="text-green-700">pago</strong>
                          ) : b.deposit_status === 'refunded' ? (
                            <strong className="text-stone-600">estornado</strong>
                          ) : (
                            <strong className="text-amber-700">pendente</strong>
                          )}
                          {' • '}
                          {b.payment_method === 'pix' ? 'Pix' : 'Cartão'}
                        </p>
                        {b.admin_notes && (
                          <p className="text-xs bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5 mt-2 text-amber-800">
                            ⚠ {b.admin_notes}
                          </p>
                        )}
                      </div>
                      <span className={`text-xs font-semibold rounded-full px-2.5 py-1 shrink-0 ${st.cls}`}>
                        {st.label}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 mt-3">
                      {b.status === 'pending' && (
                        <>
                          <button
                            onClick={() => changeBooking(b, { status: 'confirmed', deposit_status: 'paid' })}
                            className="text-xs font-semibold bg-green-600 text-white rounded-md px-3 py-1.5"
                          >
                            Confirmar pagamento manual
                          </button>
                          <button
                            onClick={() => changeBooking(b, { status: 'cancelled', cancel_reason: 'cancelado_pela_admin' })}
                            className="admin-btn-danger"
                          >
                            Cancelar
                          </button>
                        </>
                      )}
                      {b.status === 'confirmed' && (
                        <>
                          <button
                            onClick={() => changeBooking(b, { status: 'completed' })}
                            className="text-xs font-semibold bg-emerald-600 text-white rounded-md px-3 py-1.5"
                          >
                            Concluído
                          </button>
                          <button
                            onClick={() => changeBooking(b, { status: 'no_show' })}
                            className="admin-btn-secondary px-3 py-1.5 text-xs"
                          >
                            Não compareceu
                          </button>
                          <button
                            onClick={() => changeBooking(b, { status: 'cancelled', cancel_reason: 'cancelado_pela_admin' })}
                            className="admin-btn-danger"
                          >
                            Cancelar
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
              </>
            )}
            {calView === 'semanal' && (
              <div className="space-y-3">
                {(() => {
                  const [wf] = periodBounds('semana', '', '');
                  const days: string[] = [];
                  const d = new Date(`${wf}T12:00:00`);
                  for (let i = 0; i < 7; i++) {
                    days.push(isoOf(d));
                    d.setDate(d.getDate() + 1);
                  }
                  return days.map((iso) => {
                    const list = weekBookings.filter((b) => b.booking_date.slice(0, 10) === iso);
                    return (
                      <div key={iso} className="admin-card p-4">
                        <button
                          onClick={() => {
                            setDayISO(iso);
                            loadDay(iso);
                            setCalView('diario');
                          }}
                          className="font-semibold text-stone-900"
                        >
                          {formatDateLong(iso)}{' '}
                          <span className="text-xs font-normal text-stone-500">({list.length} atendimento(s))</span>
                        </button>
                        {list.length === 0 ? (
                          <p className="text-sm text-stone-400 mt-1">Sem agendamentos.</p>
                        ) : (
                          <ul className="mt-2 space-y-1">
                            {list.map((b) => (
                              <li key={b.booking_id} className="text-sm text-stone-600">
                                {b.start_time} – {b.service_name} • {b.customer_name}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  });
                })()}
              </div>
            )}
            {calView === 'mensal' && (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <button
                    onClick={() => shiftMonth(-1)}
                    className="admin-btn-secondary px-3 py-1.5 text-xs"
                  >
                    ‹ Anterior
                  </button>
                  <p className="font-semibold text-stone-900">
                    {(() => {
                      const [y, m] = calMonth.split('-').map(Number);
                      return `${MONTHS_SHORT[m - 1]} de ${y}`;
                    })()}
                  </p>
                  <button
                    onClick={() => shiftMonth(1)}
                    className="admin-btn-secondary px-3 py-1.5 text-xs"
                  >
                    Próximo ›
                  </button>
                </div>
                <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-stone-500 mb-1">
                  {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((d) => (
                    <span key={d}>{d}</span>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {(() => {
                    const [y, m] = calMonth.split('-').map(Number);
                    const first = new Date(y, m - 1, 1);
                    const offset = (first.getDay() + 6) % 7;
                    const daysInMonth = new Date(y, m, 0).getDate();
                    const cells: (string | null)[] = [
                      ...Array<string | null>(offset).fill(null),
                      ...Array.from(
                        { length: daysInMonth },
                        (_, i) => `${y}-${String(m).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`,
                      ),
                    ];
                    const todayIso = toISODate(new Date());
                    return cells.map((iso, i) => {
                      if (!iso) return <span key={`vazio-${i}`} />;
                      const count = monthBookings.filter((b) => b.booking_date.slice(0, 10) === iso).length;
                      const isToday = iso === todayIso;
                      return (
                        <button
                          key={iso}
                          onClick={() => {
                            setDayISO(iso);
                            loadDay(iso);
                            setCalView('diario');
                          }}
                          className={`aspect-square rounded-xl border text-sm flex flex-col items-center justify-center ${
                            isToday ? 'bg-gold-100 text-gold-800 border border-gold-500 font-bold' : 'bg-white border-stone-200 text-stone-700'
                          }`}
                        >
                          <span>{Number(iso.slice(8, 10))}</span>
                          {count > 0 && (
                            <span className={`text-[10px] font-bold ${isToday ? 'text-ink' : 'text-gold-700'}`}>{count}</span>
                          )}
                        </button>
                      );
                    });
                  })()}
                </div>
              </div>
            )}
            {calView === 'lista' && (
              <div className="space-y-2">
                <p className="text-xs text-stone-500">
                  Agendamentos de {rangeFrom ? brDate(rangeFrom) : '—'} a {rangeTo ? brDate(rangeTo) : '—'} (
                  {rangeBookings.length}).
                </p>
                {rangeBookings.length === 0 ? (
                  <p className="text-sm text-stone-500">Nenhum agendamento no período.</p>
                ) : (
                  rangeBookings.map((b) => (
                    <div key={b.booking_id} className="admin-card px-4 py-3 text-sm">
                      <p className="font-semibold text-stone-900">
                        {formatDateShort(b.booking_date)} às {b.start_time} — {b.service_name}
                      </p>
                      <p className="text-stone-600">
                        {b.customer_name}
                        {b.professional_name ? ` com ${b.professional_name}` : ''}
                      </p>
                      <p className="text-xs text-stone-500">
                        {STATUS_LABEL[b.status]?.label ?? b.status} • sinal {brl(b.deposit_amount_cents)} —{' '}
                        {b.deposit_status === 'paid' ? 'pago' : 'pendente'}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>
        )}

        {/* SERVIÇOS */}
        {nav === 'servicos' && (
          <section className="mt-5">
            {editingService === null ? (
              <>
            <SubTabs
              items={[['servicos', 'Serviços'], ['categorias', 'Categorias'], ['precificacao', 'Precificação']]}
              value={svcSub}
              onChange={(v) => setSvcSub(v as typeof svcSub)}
            />
            {svcSub === 'servicos' && (
              <>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="font-semibold text-stone-900">Serviços ({visibleServices.length})</h2>
              <button onClick={() => openServiceForm()} className="admin-btn-primary">
                + Novo Serviço
              </button>
            </div>
            <div className="flex flex-wrap gap-2 mb-3">
              <input
                value={serviceSearch}
                onChange={(e) => setServiceSearch(e.target.value)}
                placeholder="Buscar serviço..."
                className="admin-input flex-1 min-w-40"
              />
              <select
                value={svcProfessional}
                aria-label="Profissional"
                onChange={(e) => setSvcProfessional(e.target.value)}
                className="admin-input w-auto"
              >
                <option value="">Todas as profissionais</option>
                {professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-2 mb-3">
              {([['todos', 'Todos'], ['ativos', 'Ativos'], ['inativos', 'Inativos']] as const).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setSvcFilter(key)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold ${
                    svcFilter === key ? 'bg-gold-100 text-gold-800 border border-gold-500' : 'bg-white border border-stone-300 text-stone-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="text-xs text-stone-400 mb-3">
              O sinal de cada serviço é configurado no formulário (porcentagem ou valor
              fixo). Mudou o preço aqui, muda na hora no site.
            </p>
            <p className="text-sm font-semibold text-stone-900">
              Sem categoria{' '}
              <span className="text-xs font-normal text-stone-500">({visibleServices.length} serviço(s))</span>
            </p>
            <p className="text-xs text-stone-500 mb-3">
              Ainda não há categorias — os serviços ficam todos neste grupo. Para criar
              categorias, é preciso uma coluna nova no banco.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visibleServices.map((s) => (
                <div key={s.id} className="admin-card overflow-hidden flex flex-col">
                  {s.photo_url ? (
                    <img src={s.photo_url} alt="" className="w-full h-36 object-cover" />
                  ) : (
                    <div className="w-full h-36 bg-gold-100 flex items-center justify-center">
                      <span className="font-display text-4xl font-bold text-gold-700">{initialsOf(s.name)}</span>
                    </div>
                  )}
                  <div className="p-4 flex-1">
                    <p className="font-bold text-stone-900 uppercase text-sm flex items-center gap-2 flex-wrap">
                      <span aria-hidden className="w-2.5 h-2.5 shrink-0 rounded-full bg-gold-500" />
                      <span className="min-w-0">{s.name}</span>
                      {!s.is_active && (
                        <span className="admin-badge bg-stone-200 text-stone-600">inativo</span>
                      )}
                    </p>
                    <p className="text-sm text-stone-500 mt-1.5">
                      ⏱ {formatDuration(s.duration_minutes)}
                      {s.professional_name ? ` • ${s.professional_name}` : ''}
                    </p>
                    <p className="mt-1.5">
                      <span className="text-base font-bold text-gold-700">{brl(s.price_cents)}</span>
                      <span className="text-xs text-stone-500">
                        {` • sinal ${brl(calcAmountNowCents(s.price_cents, depositConfigOf(s), 'deposit'))}`}
                        {s.allow_full_payment ? ' • aceita pagamento integral' : ''}
                      </span>
                    </p>
                    {s.description && <p className="text-xs text-stone-400 mt-1.5">{s.description}</p>}
                  </div>
                  <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-stone-100">
                    <button onClick={() => openServiceForm(s)} className="text-sm font-semibold text-gold-700">
                      Editar
                    </button>
                    <span className="text-xs text-stone-400">{s.is_active ? 'Ativo' : 'Desativado'}</span>
                  </div>
                </div>
              ))}
              <button
                onClick={() => openServiceForm()}
                className="min-h-24 rounded-[10px] border-2 border-dashed border-stone-300 text-stone-500 font-semibold text-sm hover:border-gold-500 hover:text-gold-700 flex items-center justify-center"
              >
                + Adicionar serviço
              </button>
            </div>
              </>
            )}
            {svcSub === 'categorias' && (
              <div className="admin-card p-4">
                <p className="font-semibold text-stone-900">Sem categoria</p>
                <p className="text-sm text-stone-500 mt-1">
                  {services.length} serviço(s) vinculado(s) — todos os serviços ficam neste grupo.
                </p>
                <ul className="mt-3 space-y-1">
                  {services.map((s) => (
                    <li key={s.id} className="text-sm text-stone-600 flex justify-between gap-2">
                      <span>{s.name}</span>
                      <span className="text-xs text-stone-400 shrink-0">{brl(s.price_cents)}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-stone-500 admin-card p-3 mt-4">
                  Para criar categorias é preciso uma coluna nova na tabela de serviços — o
                  SQL pode ser preparado, e a criação depende de confirmação.
                </p>
              </div>
            )}
            {svcSub === 'precificacao' && (
              <div className="admin-card p-4">
                <h3 className="font-semibold text-stone-900 mb-1">Precificação</h3>
                <p className="text-xs text-stone-500 mb-4">
                  Calculadora de preço por serviço — rascunho local, nada é salvo. Os custos
                  fixos são rateados pelos serviços cadastrados; ajuste conforme o volume
                  real de atendimentos.
                </p>
                <p className="admin-group-title">Custos fixos mensais (R$)</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                  {(
                    [
                      ['rent', 'Aluguel e condomínio'],
                      ['utilities', 'Luz, água, internet e telefone'],
                      ['staff', 'Funcionários fixos'],
                      ['accountant', 'Contador, sistemas e assinaturas'],
                      ['prolabore', 'Pró-labore'],
                      ['taxes', 'Impostos fixos'],
                      ['other', 'Outros custos fixos'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="block">
                      <span className="admin-label">{label}</span>
                      <input
                        value={priceCosts[key]}
                        onChange={(e) => setPriceCosts({ ...priceCosts, [key]: e.target.value })}
                        inputMode="decimal"
                        placeholder="0,00"
                        className="mt-1 admin-input"
                      />
                    </label>
                  ))}
                </div>
                <p className="admin-group-title">Deduções por serviço</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
                  <label className="block">
                    <span className="admin-label">Imposto (%)</span>
                    <input
                      value={priceTaxPct}
                      onChange={(e) => setPriceTaxPct(e.target.value)}
                      inputMode="decimal"
                      placeholder="0"
                      className="mt-1 admin-input"
                    />
                  </label>
                  <label className="block">
                    <span className="admin-label">Maquininha (%)</span>
                    <input
                      value={priceFeePct}
                      onChange={(e) => setPriceFeePct(e.target.value)}
                      inputMode="decimal"
                      placeholder="0"
                      className="mt-1 admin-input"
                    />
                  </label>
                  <label className="block">
                    <span className="admin-label">Lucro desejado (%)</span>
                    <input
                      value={priceProfitPct}
                      onChange={(e) => setPriceProfitPct(e.target.value)}
                      inputMode="decimal"
                      placeholder="0"
                      className="mt-1 admin-input"
                    />
                  </label>
                </div>
                <div className="space-y-2">
                  {services.map((s) => {
                    const totalFixed = Object.values(priceCosts).reduce((acc, v) => acc + numBRL(v), 0);
                    const perService = services.length > 0 ? totalFixed / services.length : 0;
                    const pct =
                      (Number(priceTaxPct.replace(',', '.')) || 0) +
                      (Number(priceFeePct.replace(',', '.')) || 0) +
                      (Number(priceProfitPct.replace(',', '.')) || 0);
                    const suggested = perService / Math.max(0.01, 1 - pct / 100);
                    return (
                      <div key={s.id} className="flex justify-between gap-2 text-sm border-b border-stone-100 pb-2">
                        <span className="text-stone-700">{s.name}</span>
                        <span className="shrink-0">
                          <span className="text-stone-400">atual {brl(s.price_cents)} · </span>
                          <span className="font-semibold text-stone-900">
                            mínimo sugerido {brl(Math.round(suggested * 100))}
                          </span>
                        </span>
                      </div>
                    );
                  })}
                  {services.length === 0 && (
                    <p className="text-sm text-stone-500">Cadastre um serviço para ver a sugestão.</p>
                  )}
                </div>
              </div>
            )}
              </>
            ) : (
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-4">
                  <button
                    onClick={() => setEditingService(null)}
                    className="text-sm font-semibold text-gold-700"
                  >
                    ‹ Voltar
                  </button>
                  <h2 className="font-semibold text-stone-900 text-lg flex-1 min-w-0 truncate">
                    {editingService.id ? serviceForm.name || 'Editar serviço' : 'Novo serviço'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setEditingService(null)}
                    className="admin-btn-secondary"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    form="service-form"
                    disabled={photoProcessing}
                    className="admin-btn-primary"
                  >
                    {photoProcessing ? 'Reduzindo a foto…' : 'Salvar Alterações'}
                  </button>
                </div>
                <form id="service-form" onSubmit={submitServiceForm}>
                <p className="admin-group-title">Informações gerais</p>
                <label className="block mb-3">
                  <span className="admin-label">Nome *</span>
                  <input
                    value={serviceForm.name}
                    onChange={(e) => setServiceForm({ ...serviceForm, name: e.target.value })}
                    className="mt-1 admin-input"
                  />
                </label>
                <label className="block mb-3">
                  <span className="admin-label">Descrição</span>
                  <input
                    value={serviceForm.description}
                    onChange={(e) => setServiceForm({ ...serviceForm, description: e.target.value })}
                    className="mt-1 admin-input"
                  />
                </label>
                <label className="block mb-3">
                  <span className="admin-label">Profissional *</span>
                  <select
                    value={serviceForm.professional_id}
                    onChange={(e) => setServiceForm({ ...serviceForm, professional_id: e.target.value })}
                    className="mt-1 admin-input"
                  >
                    {professionals.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.active === false ? ' (inativa)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                  <label className="block">
                    <span className="admin-label">Preço (R$) *</span>
                    <input
                      value={serviceForm.price}
                      onChange={(e) => setServiceForm({ ...serviceForm, price: e.target.value })}
                      placeholder="100,00"
                      inputMode="decimal"
                      className="mt-1 admin-input"
                    />
                  </label>
                  <label className="block">
                    <span className="admin-label">Duração (min) *</span>
                    <input
                      value={serviceForm.duration}
                      onChange={(e) => setServiceForm({ ...serviceForm, duration: e.target.value })}
                      placeholder="120"
                      inputMode="numeric"
                      className="mt-1 admin-input"
                    />
                  </label>
                </div>
                <label className="flex items-center gap-2 text-sm text-stone-700 mb-4">
                  <input
                    type="checkbox"
                    checked={serviceForm.is_active}
                    onChange={(e) => setServiceForm({ ...serviceForm, is_active: e.target.checked })}
                  />
                  Serviço ativo (aparece no site)
                </label>

                {/* Foto do serviço (igual à Agenda Ágil: cada serviço mostra a foto do modelo). */}
                {photoAvailable ? (
                  <div className="admin-card p-3 mb-4">
                    <p className="admin-group-title">Foto do serviço</p>
                    {serviceForm.photo_url ? (
                      <div className="flex items-start gap-3 mb-2">
                        <img src={serviceForm.photo_url} alt="Foto do serviço" className="w-[100px] h-[100px] rounded-lg object-cover" />
                        <button
                          type="button"
                          onClick={() => setServiceForm({ ...serviceForm, photo_url: '' })}
                          className="admin-danger-link"
                        >
                          Remover foto
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs text-stone-500 mb-2">Sem foto — o cartão mostra as iniciais do serviço.</p>
                    )}
                    <label className="block">
                      <span className="admin-label">
                        {serviceForm.photo_url ? 'Trocar foto' : 'Enviar foto'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={photoProcessing}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          if (!file.type.startsWith('image/')) {
                            return setError('Escolha um arquivo de imagem.');
                          }
                          try {
                            setPhotoProcessing(true);
                            const dataUrl = await resizeServicePhoto(file);
                            setServiceForm((prev) => ({ ...prev, photo_url: dataUrl }));
                          } catch (err: any) {
                            setError(err?.message || 'Não consegui processar essa foto.');
                          } finally {
                            setPhotoProcessing(false);
                          }
                        }}
                        className="mt-1 w-full text-sm text-stone-700 file:mr-3 file:rounded-full file:border-0 file:bg-gold-600 file:text-white file:font-semibold file:px-4 file:py-2"
                      />
                      <span className="text-xs text-stone-500 block mt-1">
                        {photoProcessing
                          ? 'Reduzindo a foto…'
                          : 'A foto é reduzida no celular antes de enviar (no máximo 800px).'}
                      </span>
                    </label>
                  </div>
                ) : (
                  <p className="text-xs text-stone-500 admin-card p-3 mb-4">
                    Foto do serviço (igual à Agenda Ágil): aplique o SQL de
                    db/migrations/2026-12-08-foto-servico.sql no banco para liberar.
                    Por enquanto o cartão mostra as iniciais do serviço.
                  </p>
                )}

                {/* Sinal e pagamento integral (ideia da Brenda). */}
                {depositConfigAvailable ? (
                  <div className="admin-card p-3 mb-4">
                    <p className="admin-group-title">Sinal e pagamento</p>
                    <label className="block mb-3">
                      <span className="admin-label">Sinal cobrado</span>
                      <select
                        value={serviceForm.deposit_type}
                        onChange={(e) =>
                          setServiceForm({ ...serviceForm, deposit_type: e.target.value as 'percent' | 'fixed' })
                        }
                        className="mt-1 admin-input"
                      >
                        <option value="percent">Porcentagem do preço</option>
                        <option value="fixed">Valor fixo</option>
                      </select>
                    </label>
                    {serviceForm.deposit_type === 'percent' ? (
                      <label className="block mb-3">
                        <span className="admin-label">Percentual do sinal (%)</span>
                        <input
                          value={serviceForm.deposit_percent}
                          onChange={(e) => setServiceForm({ ...serviceForm, deposit_percent: e.target.value })}
                          placeholder="50"
                          inputMode="numeric"
                          className="mt-1 admin-input"
                        />
                      </label>
                    ) : (
                      <label className="block mb-3">
                        <span className="admin-label">Valor fixo do sinal (R$)</span>
                        <input
                          value={serviceForm.deposit_fixed}
                          onChange={(e) => setServiceForm({ ...serviceForm, deposit_fixed: e.target.value })}
                          placeholder="30,00"
                          inputMode="decimal"
                          className="mt-1 admin-input"
                        />
                      </label>
                    )}
                    <label className="flex items-center gap-2 text-sm text-stone-700">
                      <input
                        type="checkbox"
                        checked={serviceForm.allow_full_payment}
                        onChange={(e) => setServiceForm({ ...serviceForm, allow_full_payment: e.target.checked })}
                      />
                      Permitir pagar o valor integral no site
                    </label>
                  </div>
                ) : (
                  <p className="text-xs text-stone-500 admin-card p-3 mb-4">
                    Sinal configurável (porcentagem, valor fixo e pagamento integral): aplique o
                    SQL de db/migrations/2026-12-07-deposit-config.sql no banco para liberar.
                    Por enquanto o sinal é sempre 50% do preço.
                  </p>
                )}
              </form>
              </div>
            )}
          </section>
        )}

        {/* PROFISSIONAIS */}
        {/* PACOTES */}
        {nav === 'pacotes' && (
          <section className="mt-5">
            <SubTabs
              items={[['vendidos', 'Pacotes vendidos'], ['modelos', 'Modelos de pacote']]}
              value={pacSub}
              onChange={(v) => setPacSub(v as typeof pacSub)}
            />
            {!packagesAvailable ? (
              <p className="text-sm text-stone-600 admin-card p-4">
                {packagesError || 'Pacotes ainda não liberados.'}
                <br />
                <span className="text-xs text-stone-500">
                  As sessões são descontadas automaticamente quando um agendamento é marcado
                  como Concluído na aba Agenda.
                </span>
              </p>
            ) : (
              <>
                {pacSub === 'modelos' && editingModel === null && (
                  <>
                <p className="text-xs text-stone-500 mb-3">
                  Modelos: sessões de um serviço por um preço fechado. Ao vender, as sessões
                  ficam disponíveis para a cliente e são descontadas sozinhas quando o
                  atendimento é concluído.
                </p>
                <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0">
                  {packageModels.map((m) => (
                    <div key={m.id} className="admin-card p-4 flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-stone-900">
                          {m.name}{' '}
                          {!m.is_active && (
                            <span className="admin-badge bg-stone-200 text-stone-600">inativo</span>
                          )}
                        </p>
                        <p className="text-sm text-stone-500">
                          {m.service_name} • {m.sessions_total} sessões • {brl(m.price_cents)}
                        </p>
                        {m.description && <p className="text-xs text-stone-400 mt-1">{m.description}</p>}
                      </div>
                      <button onClick={() => openModelForm(m)} className="text-sm font-semibold text-gold-700 shrink-0">
                        Editar
                      </button>
                    </div>
                  ))}
                  {packageModels.length === 0 && (
                    <p className="text-sm text-stone-500">Nenhum modelo de pacote ainda.</p>
                  )}
                  <button
                    onClick={() => openModelForm()}
                    className="min-h-24 rounded-2xl border-2 border-dashed border-stone-300 text-stone-500 font-semibold text-sm hover:border-gold-500 hover:text-gold-700"
                  >
                    + Adicionar modelo
                  </button>
                </div>
                  </>
                )}
                {pacSub === 'modelos' && editingModel !== null && (
                  <div>
                    <div className="flex items-center gap-3 mb-4">
                      <button
                        onClick={() => setEditingModel(null)}
                        className="text-sm font-semibold text-gold-700"
                      >
                        ‹ Voltar
                      </button>
                      <h2 className="font-semibold text-stone-900 text-lg">
                        {editingModel.id ? 'Editar modelo de pacote' : 'Novo modelo de pacote'}
                      </h2>
                    </div>
                  <form onSubmit={submitModelForm}>
                    <label className="block mb-3">
                      <span className="admin-label">Nome *</span>
                      <input
                        value={modelForm.name}
                        onChange={(e) => setModelForm({ ...modelForm, name: e.target.value })}
                        placeholder="Ex.: Pacote 5x Volume Brasileiro"
                        className="mt-1 admin-input"
                      />
                    </label>
                    <label className="block mb-3">
                      <span className="admin-label">Serviço *</span>
                      <select
                        value={modelForm.service_id}
                        onChange={(e) => setModelForm({ ...modelForm, service_id: e.target.value })}
                        className="mt-1 admin-input"
                      >
                        {services.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} — {brl(s.price_cents)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                      <label className="block">
                        <span className="admin-label">Sessões *</span>
                        <input
                          value={modelForm.sessions_total}
                          onChange={(e) => setModelForm({ ...modelForm, sessions_total: e.target.value })}
                          placeholder="5"
                          inputMode="numeric"
                          className="mt-1 admin-input"
                        />
                      </label>
                      <label className="block">
                        <span className="admin-label">Preço do pacote (R$) *</span>
                        <input
                          value={modelForm.price}
                          onChange={(e) => setModelForm({ ...modelForm, price: e.target.value })}
                          placeholder="500,00"
                          inputMode="decimal"
                          className="mt-1 admin-input"
                        />
                      </label>
                    </div>
                    <label className="block mb-3">
                      <span className="admin-label">Descrição</span>
                      <input
                        value={modelForm.description}
                        onChange={(e) => setModelForm({ ...modelForm, description: e.target.value })}
                        className="mt-1 admin-input"
                      />
                    </label>
                    <label className="flex items-center gap-2 text-sm text-stone-700 mb-4">
                      <input
                        type="checkbox"
                        checked={modelForm.is_active}
                        onChange={(e) => setModelForm({ ...modelForm, is_active: e.target.checked })}
                      />
                      Modelo ativo (pode ser vendido)
                    </label>
                    <div className="sticky bottom-0 bg-white py-3 mt-4 flex gap-2 border-t border-stone-200">
                      <button type="submit" className="flex-1 admin-btn-primary">
                        Salvar
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingModel(null)}
                        className="flex-1 admin-btn-secondary"
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                  </div>
                )}
                {pacSub === 'vendidos' && (
                  <>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold text-stone-900">Pacotes vendidos</h3>
                  <button
                    onClick={() => setSellingPackage(true)}
                    className="admin-btn-primary"
                  >
                    + Vender pacote
                  </button>
                </div>

                {sellingPackage && (
                  <form onSubmit={submitSaleForm} className="admin-card border-gold-300 p-4 mb-4">
                    <h3 className="font-semibold text-stone-900 mb-3">Vender pacote</h3>
                    <label className="block mb-3">
                      <span className="admin-label">Pacote *</span>
                      <select
                        value={saleForm.package_model_id}
                        onChange={(e) => setSaleForm({ ...saleForm, package_model_id: e.target.value })}
                        className="mt-1 admin-input"
                      >
                        <option value="">Escolha o pacote</option>
                        {packageModels.filter((m) => m.is_active).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} — {m.sessions_total} sessões • {brl(m.price_cents)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block mb-3">
                      <span className="admin-label">Cliente *</span>
                      <input
                        value={saleForm.customer_name}
                        onChange={(e) => setSaleForm({ ...saleForm, customer_name: e.target.value })}
                        placeholder="Nome da cliente"
                        className="mt-1 admin-input"
                      />
                    </label>
                    <label className="block mb-3">
                      <span className="admin-label">WhatsApp *</span>
                      <input
                        value={saleForm.customer_phone}
                        onChange={(e) => setSaleForm({ ...saleForm, customer_phone: e.target.value })}
                        placeholder="(21) 99999-9999"
                        inputMode="tel"
                        className="mt-1 admin-input"
                      />
                    </label>
                    <label className="block mb-4">
                      <span className="admin-label">Valor pago (R$) — vazio = preço do pacote</span>
                      <input
                        value={saleForm.price_paid}
                        onChange={(e) => setSaleForm({ ...saleForm, price_paid: e.target.value })}
                        placeholder="500,00"
                        inputMode="decimal"
                        className="mt-1 admin-input"
                      />
                    </label>
                    <div className="flex gap-2">
                      <button type="submit" className="flex-1 admin-btn-primary">
                        Confirmar venda
                      </button>
                      <button
                        type="button"
                        onClick={() => setSellingPackage(false)}
                        className="flex-1 admin-btn-secondary"
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                )}

                <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0">
                  {packagePurchases.map((p) => (
                    <div key={p.id} className="admin-card p-4">
                      <p className="font-semibold text-stone-900">{p.customer_name}</p>
                      <p className="text-sm text-stone-500">
                        {p.model_name} • {p.service_name} • {brl(p.price_paid_cents)}
                      </p>
                      <p className="text-sm mt-1">
                        <span className={`admin-badge ${p.status === 'used' ? 'bg-stone-200 text-stone-600' : 'bg-green-100 text-green-800'}`}>
                          {p.sessions_remaining}/{p.sessions_total} sessões restantes
                          {p.status === 'used' ? ' • esgotado' : ''}
                        </span>
                      </p>
                    </div>
                  ))}
                  {packagePurchases.length === 0 && (
                    <p className="text-sm text-stone-500">Nenhum pacote vendido ainda.</p>
                  )}
                </div>
                  </>
                )}
              </>
            )}
          </section>
        )}

        {/* ESTOQUE */}
        {nav === 'estoque' && (
          <section className="mt-5">
            <SubTabs
              items={[['produtos', 'Produtos'], ['movimentacoes', 'Movimentações']]}
              value={estSub}
              onChange={(v) => setEstSub(v as typeof estSub)}
            />
            {!stockAvailable ? (
              <p className="text-sm text-stone-600 admin-card p-4">
                {stockError || 'Estoque ainda não liberado.'}
                <br />
                <span className="text-xs text-stone-500">
                  Ao concluir um atendimento, o material que o serviço consome é descontado
                  sozinho do estoque.
                </span>
              </p>
            ) : (
              <>
                {estSub === 'produtos' && editingProduct === null && (
                  <>
                <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0">
                  {stockProducts.map((p) => {
                    const low = Number(p.quantity) <= Number(p.min_quantity) && Number(p.min_quantity) > 0;
                    return (
                      <div key={p.id} className="admin-card p-4 flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-stone-900">
                            {p.name}{' '}
                            {low && (
                              <span className="admin-badge bg-red-100 text-red-800">
                                abaixo do mínimo
                              </span>
                            )}
                            {!p.is_active && (
                              <span className="admin-badge bg-stone-200 text-stone-600">inativo</span>
                            )}
                          </p>
                          <p className="text-sm text-stone-500">
                            {p.quantity} {p.unit} • mínimo {p.min_quantity} {p.unit}
                            {p.cost_cents !== null && <> • custo {brl(p.cost_cents)}</>}
                          </p>
                        </div>
                        <button onClick={() => openProductForm(p)} className="text-sm font-semibold text-gold-700 shrink-0">
                          Editar
                        </button>
                      </div>
                    );
                  })}
                  {stockProducts.length === 0 && (
                    <p className="text-sm text-stone-500">Nenhum produto cadastrado.</p>
                  )}
                  <button
                    onClick={() => openProductForm()}
                    className="min-h-24 rounded-2xl border-2 border-dashed border-stone-300 text-stone-500 font-semibold text-sm hover:border-gold-500 hover:text-gold-700"
                  >
                    + Adicionar produto
                  </button>
                </div>
                  </>
                )}
                {estSub === 'produtos' && editingProduct !== null && (
                  <div>
                    <div className="flex items-center gap-3 mb-4">
                      <button
                        onClick={() => setEditingProduct(null)}
                        className="text-sm font-semibold text-gold-700"
                      >
                        ‹ Voltar
                      </button>
                      <h2 className="font-semibold text-stone-900 text-lg">
                        {editingProduct.id ? 'Editar produto' : 'Novo produto'}
                      </h2>
                    </div>
                  <form onSubmit={submitProductForm}>
                    <label className="block mb-3">
                      <span className="admin-label">Nome *</span>
                      <input
                        value={productForm.name}
                        onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                        placeholder="Ex.: Cola para cílios 5ml"
                        className="mt-1 admin-input"
                      />
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                      <label className="block">
                        <span className="admin-label">Unidade</span>
                        <input
                          value={productForm.unit}
                          onChange={(e) => setProductForm({ ...productForm, unit: e.target.value })}
                          placeholder="un, ml, g..."
                          className="mt-1 admin-input"
                        />
                      </label>
                      <label className="block">
                        <span className="admin-label">Custo (R$)</span>
                        <input
                          value={productForm.cost}
                          onChange={(e) => setProductForm({ ...productForm, cost: e.target.value })}
                          placeholder="0,00"
                          inputMode="decimal"
                          className="mt-1 admin-input"
                        />
                      </label>
                      <label className="block">
                        <span className="admin-label">Quantidade atual</span>
                        <input
                          value={productForm.quantity}
                          onChange={(e) => setProductForm({ ...productForm, quantity: e.target.value })}
                          inputMode="decimal"
                          className="mt-1 admin-input"
                        />
                      </label>
                      <label className="block">
                        <span className="admin-label">Quantidade mínima</span>
                        <input
                          value={productForm.min_quantity}
                          onChange={(e) => setProductForm({ ...productForm, min_quantity: e.target.value })}
                          inputMode="decimal"
                          className="mt-1 admin-input"
                        />
                      </label>
                    </div>
                    <label className="flex items-center gap-2 text-sm text-stone-700 mb-4">
                      <input
                        type="checkbox"
                        checked={productForm.is_active}
                        onChange={(e) => setProductForm({ ...productForm, is_active: e.target.checked })}
                      />
                      Produto ativo
                    </label>
                    <div className="sticky bottom-0 bg-white py-3 mt-4 flex gap-2 border-t border-stone-200">
                      <button type="submit" className="flex-1 admin-btn-primary">
                        Salvar
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingProduct(null)}
                        className="flex-1 admin-btn-secondary"
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                  </div>
                )}
                {estSub === 'movimentacoes' && (
                  <>
                <h3 className="font-semibold text-stone-900 mb-3">Movimentar estoque</h3>
                <form onSubmit={submitMovementForm} className="admin-card p-4">
                  <label className="block mb-3">
                    <span className="admin-label">Produto *</span>
                    <select
                      value={movementForm.product_id}
                      onChange={(e) => setMovementForm({ ...movementForm, product_id: e.target.value })}
                      className="mt-1 admin-input"
                    >
                      <option value="">Escolha o produto</option>
                      {stockProducts.filter((p) => p.is_active).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.quantity} {p.unit})
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                    <label className="block">
                      <span className="admin-label">Tipo *</span>
                      <select
                        value={movementForm.kind}
                        onChange={(e) => setMovementForm({ ...movementForm, kind: e.target.value as 'in' | 'out' | 'adjust' })}
                        className="mt-1 admin-input"
                      >
                        <option value="in">Entrada (compra)</option>
                        <option value="out">Saída (uso/perda)</option>
                        <option value="adjust">Ajuste (contagem)</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="admin-label">Quantidade *</span>
                      <input
                        value={movementForm.quantity}
                        onChange={(e) => setMovementForm({ ...movementForm, quantity: e.target.value })}
                        inputMode="decimal"
                        className="mt-1 admin-input"
                      />
                    </label>
                  </div>
                  <label className="block mb-4">
                    <span className="admin-label">Motivo</span>
                    <input
                      value={movementForm.reason}
                      onChange={(e) => setMovementForm({ ...movementForm, reason: e.target.value })}
                      placeholder="Ex.: compra no fornecedor"
                      className="mt-1 admin-input"
                    />
                  </label>
                  <button type="submit" className="w-full admin-btn-primary">
                    Registrar movimentação
                  </button>
                </form>

                <h3 className="font-semibold text-stone-900 mt-6 mb-3">Movimentações recentes</h3>
                <div className="space-y-2">
                  {stockMovements.slice(0, 20).map((m) => (
                    <div key={m.id} className="admin-card px-4 py-2.5 text-sm">
                      <span className={`admin-badge mr-2 ${m.kind === 'in' ? 'bg-green-100 text-green-800' : m.kind === 'out' ? 'bg-red-100 text-red-800' : 'bg-stone-200 text-stone-600'}`}>
                        {m.kind === 'in' ? 'Entrada' : m.kind === 'out' ? 'Saída' : 'Ajuste'}
                      </span>
                      <span className="font-semibold text-stone-900">{m.quantity} {m.product_unit}</span>
                      {' '}{m.product_name}
                      {m.reason && <span className="text-stone-500"> — {m.reason}</span>}
                      <span className="block text-xs text-stone-400">
                        {new Date(m.created_at).toLocaleString('pt-BR', {
                          day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
                        })}
                      </span>
                    </div>
                  ))}
                  {stockMovements.length === 0 && (
                    <p className="text-sm text-stone-500">Nenhuma movimentação ainda.</p>
                  )}
                </div>

                <h3 className="font-semibold text-stone-900 mt-6 mb-3">Consumo por serviço</h3>
                <p className="text-xs text-stone-500 mb-3">
                  O que cada atendimento consome. É descontado sozinho quando o agendamento é
                  marcado como Concluído.
                </p>
                <form onSubmit={submitUsageForm} className="admin-card p-4 mb-4">
                  <label className="block mb-3">
                    <span className="admin-label">Serviço *</span>
                    <select
                      value={usageForm.service_id}
                      onChange={(e) => setUsageForm({ ...usageForm, service_id: e.target.value })}
                      className="mt-1 admin-input"
                    >
                      <option value="">Escolha o serviço</option>
                      {services.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                    <label className="block">
                      <span className="admin-label">Produto *</span>
                      <select
                        value={usageForm.product_id}
                        onChange={(e) => setUsageForm({ ...usageForm, product_id: e.target.value })}
                        className="mt-1 admin-input"
                      >
                        <option value="">Escolha o produto</option>
                        {stockProducts.filter((p) => p.is_active).map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="admin-label">Qtd. por atendimento *</span>
                      <input
                        value={usageForm.quantity_per_service}
                        onChange={(e) => setUsageForm({ ...usageForm, quantity_per_service: e.target.value })}
                        placeholder="1"
                        inputMode="decimal"
                        className="mt-1 admin-input"
                      />
                    </label>
                  </div>
                  <button type="submit" className="w-full admin-btn-primary">
                    Vincular consumo
                  </button>
                </form>
                <div className="space-y-2">
                  {stockUsage.map((u) => (
                    <div key={`${u.service_id}-${u.product_id}`} className="admin-card px-4 py-2.5 text-sm flex items-center justify-between gap-2">
                      <span>
                        <span className="font-semibold text-stone-900">{u.service_name}</span>
                        {' '}usa {u.quantity_per_service} {u.product_unit} de {u.product_name}
                      </span>
                      <button
                        onClick={() => removeUsage(u.service_id, u.product_id)}
                        className="admin-danger-link text-xs shrink-0"
                      >
                        Remover
                      </button>
                    </div>
                  ))}
                  {stockUsage.length === 0 && (
                    <p className="text-sm text-stone-500">Nenhum consumo vinculado ainda.</p>
                  )}
                </div>
                  </>
                )}
              </>
            )}
          </section>
        )}

        {/* ANAMNESE */}
        {nav === 'anamneses' && (
          <section className="mt-5">
            <SubTabs
              items={[['modelos', 'Modelos anamneses'], ['preenchidas', 'Últimas preenchidas']]}
              value={anaSub}
              onChange={(v) => setAnaSub(v as typeof anaSub)}
            />
            {!anamneseAvailable ? (
              <p className="text-sm text-stone-600 admin-card p-4">
                {anamneseError || 'Anamnese ainda não liberada.'}
              </p>
            ) : (
              <>
                {anaSub === 'modelos' && (
                  <>
                <p className="text-xs text-stone-500 mb-3">
                  A cliente preenche o questionário pelo link antes do atendimento e assina
                  com o nome completo. O modelo padrão é usado quando o link é gerado.
                </p>
                <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0">
                  {anamneseTemplates.map((t) => (
                    <div key={t.id} className="admin-card p-4 flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-stone-900">
                          {t.name}{' '}
                          {t.is_default && (
                            <span className="admin-badge bg-green-100 text-green-800">padrão</span>
                          )}
                        </p>
                        <p className="text-sm text-stone-500">{t.questions.length} perguntas</p>
                      </div>
                      <div className="flex gap-3 shrink-0">
                        <button onClick={() => openTemplateForm(t)} className="text-sm font-semibold text-gold-700">
                          Editar
                        </button>
                        <button onClick={() => removeTemplate(t.id)} className="admin-danger-link">
                          Apagar
                        </button>
                      </div>
                    </div>
                  ))}
                  {anamneseTemplates.length === 0 && (
                    <p className="text-sm text-stone-500">Nenhum modelo ainda — crie o primeiro.</p>
                  )}
                </div>

                {editingTemplate !== null && (
                  <AdminModal
                    title={editingTemplate.id ? 'Editar modelo' : 'Novo modelo de anamnese'}
                    onClose={() => setEditingTemplate(null)}
                  >
                  <form onSubmit={submitTemplateForm}>
                    <label className="block mb-3">
                      <span className="admin-label">Nome *</span>
                      <input
                        value={templateForm.name}
                        onChange={(e) => setTemplateForm({ ...templateForm, name: e.target.value })}
                        placeholder="Ex.: Anamnese — Lash design"
                        className="mt-1 admin-input"
                      />
                    </label>
                    <label className="flex items-center gap-2 text-sm text-stone-700 mb-4">
                      <input
                        type="checkbox"
                        checked={templateForm.is_default}
                        onChange={(e) => setTemplateForm({ ...templateForm, is_default: e.target.checked })}
                      />
                      Modelo padrão (usado ao gerar o link)
                    </label>
                    <h4 className="admin-group-title">Perguntas</h4>
                    {templateForm.questions.map((q, i) => (
                      <div key={i} className="border border-stone-200 rounded-xl p-3 mb-2">
                        <input
                          value={q.label}
                          onChange={(e) => updateTemplateQuestion(i, { label: e.target.value })}
                          placeholder={`Pergunta ${i + 1}`}
                          className="admin-input py-2 mb-2"
                        />
                        <div className="flex items-center gap-2">
                          <select
                            value={q.type}
                            onChange={(e) => updateTemplateQuestion(i, { type: e.target.value as AnamneseQuestion['type'] })}
                            className="flex-1 admin-input px-2 py-2"
                          >
                            <option value="text">Resposta curta</option>
                            <option value="textarea">Resposta longa</option>
                            <option value="yes_no">Sim / Não</option>
                            <option value="options">Múltipla escolha</option>
                          </select>
                          <label className="flex items-center gap-1 text-xs text-stone-600">
                            <input
                              type="checkbox"
                              checked={q.required}
                              onChange={(e) => updateTemplateQuestion(i, { required: e.target.checked })}
                            />
                            obrigatória
                          </label>
                          <button
                            type="button"
                            onClick={() => removeTemplateQuestion(i)}
                            className="admin-danger-link text-xs"
                          >
                            Remover
                          </button>
                        </div>
                        {q.type === 'options' && (
                          <input
                            value={(q.options || []).join(', ')}
                            onChange={(e) =>
                              updateTemplateQuestion(i, {
                                options: e.target.value.split(',').map((o) => o.trim()).filter(Boolean),
                              })
                            }
                            placeholder="Opções separadas por vírgula (mín. 2)"
                            className="admin-input py-2 mt-2"
                          />
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={addTemplateQuestion}
                      className="text-sm font-semibold text-gold-700 mb-4"
                    >
                      + Adicionar pergunta
                    </button>
                    <div className="flex gap-2">
                      <button type="submit" className="flex-1 admin-btn-primary">
                        Salvar
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingTemplate(null)}
                        className="flex-1 admin-btn-secondary"
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                  </AdminModal>
                )}

                <h3 className="font-semibold text-stone-900 mt-6 mb-3">Próximos agendamentos</h3>
                <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0">
                  {anamneseBookings.map((b) => {
                    const url = anamneseLinks[b.id] || (b.token ? `${window.location.origin}/anamnese?token=${b.token}` : '');
                    return (
                      <div key={b.id} className="admin-card p-4">
                        <p className="font-semibold text-stone-900">{b.customer_name}</p>
                        <p className="text-sm text-stone-500">
                          {b.service_name} • {formatDateLong(b.booking_date)} às {b.start_time.slice(0, 5)}
                        </p>
                        {b.submitted_at ? (
                          <p className="text-sm mt-1">
                            <span className="admin-badge bg-green-100 text-green-800">
                              ✓ Anamnese enviada
                            </span>
                          </p>
                        ) : url ? (
                          <div className="mt-2">
                            <input
                              value={url}
                              readOnly
                              onFocus={(e) => e.target.select()}
                              className="admin-input py-2 text-xs mb-2"
                            />
                            <div className="flex gap-2">
                              <button
                                onClick={() => {
                                  navigator.clipboard?.writeText(url).then(() => flash('Link copiado.'));
                                }}
                                className="flex-1 admin-btn-primary"
                              >
                                Copiar link
                              </button>
                              <a
                                href={anamneseWhatsAppUrl(b, url)}
                                target="_blank"
                                rel="noreferrer"
                                className="flex-1 text-center bg-green-600 text-white text-sm font-semibold rounded-full py-2"
                              >
                                Enviar no WhatsApp
                              </a>
                            </div>
                          </div>
                        ) : (
                          <button
                            onClick={() => handleGenerateLink(b)}
                            className="mt-2 admin-btn-primary"
                          >
                            Gerar link da anamnese
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {anamneseBookings.length === 0 && (
                    <p className="text-sm text-stone-500">Nenhum agendamento futuro.</p>
                  )}
                </div>

                  </>
                )}
                {anaSub === 'preenchidas' && (
                  <>
                <h3 className="font-semibold text-stone-900 mb-3">Anamneses enviadas</h3>
                <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0">
                  {anamneseResponses.map((r) => (
                    <div key={r.id} className="admin-card p-4">
                      <p className="font-semibold text-stone-900">{r.customer_name}</p>
                      <p className="text-sm text-stone-500">
                        {r.service_name} • {formatDateLong(r.booking_date)} às {r.start_time.slice(0, 5)}
                      </p>
                      <p className="text-xs text-stone-400">
                        Enviada em{' '}
                        {new Date(r.submitted_at).toLocaleString('pt-BR', {
                          day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
                        })}
                        {' '}• Assinatura: {r.signature_name}
                      </p>
                      <button
                        onClick={() => setExpandedResponse(expandedResponse === r.id ? null : r.id)}
                        className="text-sm font-semibold text-gold-700 mt-2"
                      >
                        {expandedResponse === r.id ? 'Ocultar respostas' : 'Ver respostas'}
                      </button>
                      {expandedResponse === r.id && (
                        <div className="mt-2 space-y-2 border-t border-stone-100 pt-2">
                          {(r.template_questions || []).map((q) => (
                            <div key={q.id} className="text-sm">
                              <p className="font-semibold text-stone-700">{q.label}</p>
                              <p className="text-stone-600">{r.answers?.[q.id] || '—'}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                  {anamneseResponses.length === 0 && (
                    <p className="text-sm text-stone-500">Nenhuma anamnese enviada ainda.</p>
                  )}
                </div>
                  </>
                )}
              </>
            )}
          </section>
        )}

        {/* RECORRÊNCIAS (aba de Agendamentos) */}
        {nav === 'agendamentos' && agSub === 'recorrencias' && (
          <section className="mt-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-stone-900">Recorrências</h2>
              {recurrencesAvailable && (
                <button
                  onClick={() => setCreatingRecurrence(true)}
                  className="admin-btn-primary"
                >
                  + Nova série
                </button>
              )}
            </div>
            {!recurrencesAvailable ? (
              <p className="text-sm text-stone-600 admin-card p-4">
                {recurrencesError || 'Recorrências ainda não liberadas.'}
              </p>
            ) : (
              <>
                <p className="text-xs text-stone-500 mb-3">
                  Uma série agenda a mesma sessão toda semana, a cada 15 dias ou todo mês.
                  Cada ocorrência vira um agendamento pendente — a cliente paga o sinal em
                  "Ver meus agendamentos". A reserva de cada sessão só libera 24h antes
                  do atendimento.
                </p>

                {recurrenceResult && (
                  <div className="admin-card p-4 mb-4 text-sm">
                    <p className="font-semibold text-stone-900">
                      {recurrenceResult.created.length} sessões agendadas
                    </p>
                    {recurrenceResult.skipped.length > 0 && (
                      <div className="mt-2">
                        <p className="font-semibold text-red-700">
                          {recurrenceResult.skipped.length} datas puladas:
                        </p>
                        {recurrenceResult.skipped.map((s) => (
                          <p key={s.date} className="text-stone-600">
                            {formatDateLong(s.date)} — {s.reason}
                          </p>
                        ))}
                      </div>
                    )}
                    <button
                      onClick={() => setRecurrenceResult(null)}
                      className="text-gold-700 font-semibold mt-2"
                    >
                      Fechar
                    </button>
                  </div>
                )}

                {creatingRecurrence && (
                  <form onSubmit={submitRecurrenceForm} className="admin-card border-gold-300 p-4 mb-4">
                    <h3 className="font-semibold text-stone-900 mb-3">Nova série recorrente</h3>
                    <label className="block mb-3">
                      <span className="admin-label">Serviço *</span>
                      <select
                        value={recurrenceForm.service_id}
                        onChange={(e) => setRecurrenceForm({ ...recurrenceForm, service_id: e.target.value })}
                        className="mt-1 admin-input"
                      >
                        <option value="">Escolha o serviço</option>
                        {services.filter((s) => s.is_active).map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} — {brl(s.price_cents)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block mb-3">
                      <span className="admin-label">Profissional</span>
                      <select
                        value={recurrenceForm.professional_id}
                        onChange={(e) => setRecurrenceForm({ ...recurrenceForm, professional_id: e.target.value })}
                        className="mt-1 admin-input"
                      >
                        <option value="">A do serviço</option>
                        {professionals.filter((p) => p.active).map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block mb-3">
                      <span className="admin-label">Cliente *</span>
                      <input
                        value={recurrenceForm.customer_name}
                        onChange={(e) => setRecurrenceForm({ ...recurrenceForm, customer_name: e.target.value })}
                        placeholder="Nome da cliente"
                        className="mt-1 admin-input"
                      />
                    </label>
                    <label className="block mb-3">
                      <span className="admin-label">WhatsApp *</span>
                      <input
                        value={recurrenceForm.customer_phone}
                        onChange={(e) => setRecurrenceForm({ ...recurrenceForm, customer_phone: e.target.value })}
                        placeholder="(21) 99999-9999"
                        inputMode="tel"
                        className="mt-1 admin-input"
                      />
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                      <label className="block">
                        <span className="admin-label">Frequência *</span>
                        <select
                          value={recurrenceForm.frequency}
                          onChange={(e) => setRecurrenceForm({ ...recurrenceForm, frequency: e.target.value as 'weekly' | 'biweekly' | 'monthly' })}
                          className="mt-1 admin-input"
                        >
                          <option value="weekly">Toda semana</option>
                          <option value="biweekly">A cada 15 dias</option>
                          <option value="monthly">Todo mês</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="admin-label">Nº de sessões *</span>
                        <input
                          value={recurrenceForm.occurrences}
                          onChange={(e) => setRecurrenceForm({ ...recurrenceForm, occurrences: e.target.value })}
                          placeholder="4"
                          inputMode="numeric"
                          className="mt-1 admin-input"
                        />
                      </label>
                      <label className="block">
                        <span className="admin-label">Primeira sessão *</span>
                        <input
                          type="date"
                          value={recurrenceForm.start_date}
                          onChange={(e) => setRecurrenceForm({ ...recurrenceForm, start_date: e.target.value })}
                          className="mt-1 admin-input"
                        />
                      </label>
                      <label className="block">
                        <span className="admin-label">Horário *</span>
                        <input
                          type="time"
                          value={recurrenceForm.start_time}
                          onChange={(e) => setRecurrenceForm({ ...recurrenceForm, start_time: e.target.value })}
                          className="mt-1 admin-input"
                        />
                      </label>
                    </div>
                    <label className="block mb-4">
                      <span className="admin-label">Pagamento preferido</span>
                      <select
                        value={recurrenceForm.payment_method}
                        onChange={(e) => setRecurrenceForm({ ...recurrenceForm, payment_method: e.target.value as 'pix' | 'card' })}
                        className="mt-1 admin-input"
                      >
                        <option value="pix">Pix</option>
                        <option value="card">Cartão</option>
                      </select>
                    </label>
                    <div className="flex gap-2">
                      <button type="submit" className="flex-1 admin-btn-primary">
                        Criar série
                      </button>
                      <button
                        type="button"
                        onClick={() => setCreatingRecurrence(false)}
                        className="flex-1 admin-btn-secondary"
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                )}

                <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0">
                  {recurrences.map((r) => (
                    <div key={r.id} className="admin-card p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-stone-900">
                            {r.customer_name}{' '}
                            {r.status === 'cancelled' && (
                              <span className="admin-badge bg-stone-200 text-stone-600">cancelada</span>
                            )}
                          </p>
                          <p className="text-sm text-stone-500">
                            {`${r.service_name}${r.professional_name ? ` • ${r.professional_name}` : ''} • ${r.frequency === 'weekly' ? 'toda semana' : r.frequency === 'biweekly' ? 'a cada 15 dias' : 'todo mês'} • ${r.occurrences}x às ${r.start_time.slice(0, 5)}`}
                          </p>
                          <p className="text-xs text-stone-400 mt-1">
                            {r.total ?? 0} agendamentos • {r.confirmed ?? 0} confirmados • {r.pending ?? 0} pendentes
                            {' '}• desde {formatDateLong(r.start_date)}
                          </p>
                        </div>
                        <div className="flex flex-col gap-1 shrink-0">
                          <button
                            onClick={() => toggleRecurrenceOccurrences(r.id)}
                            className="text-sm font-semibold text-gold-700"
                          >
                            {expandedRecurrence === r.id ? 'Ocultar' : 'Ver sessões'}
                          </button>
                          {r.status === 'active' && (
                            <button
                              onClick={() => handleCancelRecurrence(r.id)}
                              className="admin-danger-link"
                            >
                              Cancelar série
                            </button>
                          )}
                        </div>
                      </div>
                      {expandedRecurrence === r.id && (
                        <div className="mt-3 space-y-1 border-t border-stone-100 pt-2">
                          {recurrenceOccurrences.map((o) => (
                            <p key={o.booking_id} className="text-sm text-stone-600">
                              {formatDateLong(o.booking_date)} às {o.start_time.slice(0, 5)} —{' '}
                              <span className="font-semibold">
                                {o.status === 'confirmed' ? 'Confirmado' : o.status === 'pending' ? 'Aguardando sinal' : o.status === 'completed' ? 'Concluído' : o.status === 'cancelled' ? 'Cancelado' : o.status}
                              </span>
                            </p>
                          ))}
                          {recurrenceOccurrences.length === 0 && (
                            <p className="text-sm text-stone-500">Nenhum agendamento nesta série.</p>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                  {recurrences.length === 0 && (
                    <p className="text-sm text-stone-500">Nenhuma série recorrente ainda.</p>
                  )}
                </div>
              </>
            )}
          </section>
        )}

        {/* ENTRADAS / SAÍDAS DE CAIXA (+ Comissões, que fica em Profissionais) */}
        {(nav === 'entradas' || nav === 'saidas' || (nav === 'profissionais' && proSub === 'comissoes')) && (
          <section className="mt-5">
            {nav === 'entradas' && (
              <SubTabs
                items={[['lista', 'Lista de todas as entradas'], ['formas', 'Formas de pagamento'], ['fechamento', 'Fechamento']]}
                value={entSub}
                onChange={(v) => setEntSub(v as typeof entSub)}
              />
            )}
            {nav === 'saidas' && (
              <SubTabs
                items={[['adicionar', 'Adicionar Saída'], ['lista', 'Lista de todas as saídas'], ['classificacoes', 'Classificações']]}
                value={saiSub}
                onChange={(v) => {
                  setSaiSub(v as typeof saiSub);
                  if (v === 'adicionar') setCashMovementForm((f) => ({ ...f, kind: 'out' }));
                }}
              />
            )}
            {((nav === 'entradas' && entSub === 'lista') || (nav === 'saidas' && saiSub === 'lista')) && (
              <>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="font-semibold text-stone-900">
                {cashFrom && cashTo ? `${brDate(cashFrom)} a ${brDate(cashTo)}` : 'Caixa'}
              </h2>
              <button
                onClick={exportCashCSV}
                disabled={cashMovements.length === 0}
                className="admin-btn-secondary px-3 py-1.5 text-xs shrink-0"
              >
                Exportar CSV
              </button>
            </div>
            <div className="flex gap-2 flex-wrap mb-3">
              {(
                [
                  ['hoje', 'Hoje'],
                  ['semana', 'Semana'],
                  ['mes', 'Mês'],
                  ['mes_anterior', 'Mês anterior'],
                  ['personalizado', 'Personalizado'],
                ] as [Period, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => applyCashPeriod(key)}
                  className={`px-3.5 py-1.5 rounded-full text-sm font-semibold whitespace-nowrap ${
                    cashPeriod === key ? 'bg-gold-100 text-gold-800 border border-gold-500' : 'bg-white border border-stone-200 text-stone-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {cashPeriod === 'personalizado' && (
              <div className="flex items-end gap-2 mb-3">
                <label className="text-xs font-semibold text-stone-600">
                  De
                  <input
                    type="date"
                    value={cashCustomFrom}
                    onChange={(e) => setCashCustomFrom(e.target.value)}
                    className="mt-1 admin-input py-2"
                  />
                </label>
                <label className="text-xs font-semibold text-stone-600">
                  Até
                  <input
                    type="date"
                    value={cashCustomTo}
                    onChange={(e) => setCashCustomTo(e.target.value)}
                    className="mt-1 admin-input py-2"
                  />
                </label>
                <button
                  onClick={() => applyCashPeriod('personalizado')}
                  className="admin-btn-primary"
                >
                  Aplicar
                </button>
              </div>
            )}
              </>
            )}

            {!financeAvailable ? (
              <p className="text-sm text-stone-600 admin-card p-4">
                {financeError || 'Caixa ainda não liberado.'}
                <br />
                <span className="text-xs text-stone-500">
                  As comissões são geradas sozinhas quando um atendimento é concluído — a taxa
                  de cada profissional é configurada na aba Profissionais.
                </span>
              </p>
            ) : (
              <>
                {nav === 'entradas' && entSub === 'lista' && (
                  <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                  <div className="admin-card p-4">
                    <p className="text-xs text-stone-500">Entradas no período</p>
                    <p className="text-lg font-bold text-green-700">{brl(financeSummary?.total_in ?? 0)}</p>
                  </div>
                  <div className="admin-card p-4">
                    <p className="text-xs text-stone-500">Saídas no período</p>
                    <p className="text-lg font-bold text-red-700">{brl(financeSummary?.total_out ?? 0)}</p>
                  </div>
                  <div className="admin-card p-4">
                    <p className="text-xs text-stone-500">Saldo do caixa</p>
                    <p className="text-lg font-bold text-stone-900">{brl(financeSummary?.balance ?? 0)}</p>
                  </div>
                  <div className="admin-card p-4">
                    <p className="text-xs text-stone-500">Comissões a pagar</p>
                    <p className="text-lg font-bold text-stone-900">{brl(financeSummary?.pending_commissions ?? 0)}</p>
                  </div>
                </div>
                <div className="admin-card p-4 mb-4 text-sm text-stone-600">
                  <p>Sinais recebidos no período (referência): <span className="font-semibold text-stone-900">{brl(financeSummary?.signals_received ?? 0)}</span></p>
                  <p>A receber no estúdio no período (referência): <span className="font-semibold text-stone-900">{brl(financeSummary?.to_receive_at_studio ?? 0)}</span></p>
                  <p className="text-xs text-stone-400 mt-1">
                    Os sinais entram no Mercado Pago, não no caixa — por isso são só referência.
                    O saldo do caixa é só entradas menos saídas manuais.
                  </p>
                </div>

                {(financeSummary?.by_category ?? []).length > 0 && (
                  <div className="admin-card p-4 mb-4">
                    <h3 className="font-semibold text-stone-900 mb-2">Por categoria</h3>
                    {financeSummary!.by_category.map((c) => (
                      <p key={`${c.kind}-${c.category}`} className="text-sm text-stone-600 flex justify-between">
                        <span>{c.kind === 'in' ? 'Entrada' : 'Saída'} — {c.category}</span>
                        <span className="font-semibold text-stone-900">{brl(c.total)}</span>
                      </p>
                    ))}
                  </div>
                )}
                  </>
                )}
                {nav === 'saidas' && saiSub === 'lista' && (
                  <div className="admin-card p-4 mb-4">
                    <p className="text-xs text-stone-500">Saídas no período</p>
                    <p className="text-lg font-bold text-red-700">{brl(financeSummary?.total_out ?? 0)}</p>
                  </div>
                )}

                {nav === 'saidas' && saiSub === 'adicionar' && (
                  <form onSubmit={submitCashMovementForm} className="admin-card border-gold-300 p-4 mb-4">
                    <h3 className="font-semibold text-stone-900 mb-3">Nova saída</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                      <p className="text-sm text-stone-600 self-center">
                        Tipo: <span className="font-semibold text-stone-900">Saída</span>
                      </p>
                      <label className="block">
                        <span className="admin-label">Valor (R$) *</span>
                        <input
                          value={cashMovementForm.amount}
                          onChange={(e) => setCashMovementForm({ ...cashMovementForm, amount: e.target.value })}
                          placeholder="0,00"
                          inputMode="decimal"
                          className="mt-1 admin-input"
                        />
                      </label>
                    </div>
                    <label className="block mb-3">
                      <span className="admin-label">Categoria *</span>
                      <input
                        value={cashMovementForm.category}
                        onChange={(e) => setCashMovementForm({ ...cashMovementForm, category: e.target.value })}
                        list="cash-categories"
                        className="mt-1 admin-input"
                      />
                      <datalist id="cash-categories">
                        <option value="Venda de produto" />
                        <option value="Compra de material" />
                        <option value="Pagamento de comissão" />
                        <option value="Retirada" />
                        <option value="Taxa" />
                        <option value="Outros" />
                      </datalist>
                    </label>
                    <label className="block mb-3">
                      <span className="admin-label">Descrição</span>
                      <input
                        value={cashMovementForm.description}
                        onChange={(e) => setCashMovementForm({ ...cashMovementForm, description: e.target.value })}
                        placeholder="Ex.: venda de cola 5ml"
                        className="mt-1 admin-input"
                      />
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                      <label className="block">
                        <span className="admin-label">Data</span>
                        <input
                          type="date"
                          value={cashMovementForm.movement_date}
                          onChange={(e) => setCashMovementForm({ ...cashMovementForm, movement_date: e.target.value })}
                          className="mt-1 admin-input"
                        />
                      </label>
                      <label className="block">
                        <span className="admin-label">Pagamento</span>
                        <select
                          value={cashMovementForm.payment_method}
                          onChange={(e) => setCashMovementForm({ ...cashMovementForm, payment_method: e.target.value as 'pix' | 'card' | 'cash' })}
                          className="mt-1 admin-input"
                        >
                          <option value="cash">Dinheiro</option>
                          <option value="pix">Pix</option>
                          <option value="card">Cartão</option>
                        </select>
                      </label>
                    </div>
                    <label className="block mb-4">
                      <span className="admin-label">Profissional (opcional)</span>
                      <select
                        value={cashMovementForm.professional_id}
                        onChange={(e) => setCashMovementForm({ ...cashMovementForm, professional_id: e.target.value })}
                        className="mt-1 admin-input"
                      >
                        <option value="">Nenhuma</option>
                        {professionals.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </label>
                    <div className="flex gap-2">
                      <button type="submit" className="flex-1 admin-btn-primary">
                        Registrar
                      </button>
                      <button
                        type="button"
                        onClick={() => setSaiSub('lista')}
                        className="flex-1 admin-btn-secondary"
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                )}

                {((nav === 'entradas' && entSub === 'lista') || (nav === 'saidas' && saiSub === 'lista')) && (
                <div className="space-y-2 mb-6">
                  {cashMovements
                    .filter((m) => (nav === 'entradas' ? m.kind === 'in' : m.kind === 'out'))
                    .map((m) => (
                    <div key={m.id} className="admin-card px-4 py-2.5 text-sm flex items-center justify-between gap-2">
                      <span>
                        <span className={`admin-badge mr-2 ${m.kind === 'in' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                          {m.kind === 'in' ? 'Entrada' : 'Saída'}
                        </span>
                        <span className="font-semibold text-stone-900">{brl(m.amount_cents)}</span>
                        {' '}— {m.category}
                        {m.description && <span className="text-stone-500"> ({m.description})</span>}
                        <span className="block text-xs text-stone-400">
                          {`${brDate(m.movement_date)} • ${m.payment_method === 'cash' ? 'Dinheiro' : m.payment_method === 'pix' ? 'Pix' : 'Cartão'}${m.professional_name ? ` • ${m.professional_name}` : ''}`}
                        </span>
                      </span>
                      <button onClick={() => removeCashMovement(m.id)} className="admin-danger-link text-xs shrink-0">
                        Apagar
                      </button>
                    </div>
                  ))}
                  {cashMovements.filter((m) => (nav === 'entradas' ? m.kind === 'in' : m.kind === 'out')).length === 0 && (
                    <p className="text-sm text-stone-500">
                      {nav === 'entradas' ? 'Nenhuma entrada no período.' : 'Nenhuma saída no período.'}
                    </p>
                  )}
                </div>
                )}

                {nav === 'entradas' && entSub === 'formas' && (
                  <div className="admin-card p-4">
                    <h3 className="font-semibold text-stone-900 mb-1">Formas de pagamento</h3>
                    <p className="text-xs text-stone-500 mb-3">
                      Métodos usados nas entradas do período — a lista é montada a partir dos
                      lançamentos reais. Não há cadastro próprio de formas de pagamento.
                    </p>
                    {(() => {
                      const counts = new Map<string, { n: number; total: number }>();
                      cashMovements
                        .filter((m) => m.kind === 'in')
                        .forEach((m) => {
                          const key =
                            m.payment_method === 'cash' ? 'Dinheiro' : m.payment_method === 'pix' ? 'Pix' : 'Cartão';
                          const cur = counts.get(key) ?? { n: 0, total: 0 };
                          counts.set(key, { n: cur.n + 1, total: cur.total + m.amount_cents });
                        });
                      const rows = [...counts.entries()];
                      if (rows.length === 0)
                        return <p className="text-sm text-stone-500">Nenhuma entrada no período.</p>;
                      return rows.map(([name, v]) => (
                        <p key={name} className="text-sm text-stone-600 flex justify-between border-b border-stone-100 py-2">
                          <span>
                            {name} <span className="text-xs text-stone-400">({v.n})</span>
                          </span>
                          <span className="font-semibold text-stone-900">{brl(v.total)}</span>
                        </p>
                      ));
                    })()}
                  </div>
                )}

                {nav === 'saidas' && saiSub === 'classificacoes' && (
                  <div className="admin-card p-4">
                    <h3 className="font-semibold text-stone-900 mb-1">Classificações</h3>
                    <p className="text-xs text-stone-500 mb-3">
                      Categorias usadas nas saídas. A classificação é escolhida ao lançar a
                      saída — não há cadastro separado de classificações.
                    </p>
                    {(['Geral', 'Investimento', 'Estoque'] as const).map((cat) => {
                      const list = cashMovements.filter((m) => m.kind === 'out' && m.category === cat);
                      const total = list.reduce((acc, m) => acc + m.amount_cents, 0);
                      return (
                        <p key={cat} className="text-sm text-stone-600 flex justify-between border-b border-stone-100 py-2">
                          <span>
                            {cat} <span className="text-xs text-stone-400">({list.length})</span>
                          </span>
                          <span className="font-semibold text-stone-900">{brl(total)}</span>
                        </p>
                      );
                    })}
                    {[...new Set(
                      cashMovements
                        .filter((m) => m.kind === 'out' && !['Geral', 'Investimento', 'Estoque'].includes(m.category))
                        .map((m) => m.category),
                    )].map((cat) => {
                      const list = cashMovements.filter((m) => m.kind === 'out' && m.category === cat);
                      const total = list.reduce((acc, m) => acc + m.amount_cents, 0);
                      return (
                        <p key={cat} className="text-sm text-stone-600 flex justify-between border-b border-stone-100 py-2">
                          <span>
                            {cat} <span className="text-xs text-stone-400">({list.length})</span>
                          </span>
                          <span className="font-semibold text-stone-900">{brl(total)}</span>
                        </p>
                      );
                    })}
                  </div>
                )}

                {nav === 'profissionais' && proSub === 'comissoes' && (
                  <>
                <h3 className="font-semibold text-stone-900 mb-3">Comissões</h3>
                <p className="text-xs text-stone-500 mb-3">
                  Geradas sozinhas ao concluir o atendimento, com a taxa da profissional
                  (aba Profissionais). Valor = % do preço cheio do serviço.
                </p>
                <div className="space-y-2 mb-6">
                  {commissions.map((c) => (
                    <div key={c.id} className="admin-card px-4 py-2.5 text-sm flex items-center justify-between gap-2">
                      <span>
                        <span className="font-semibold text-stone-900">{c.professional_name}</span>
                        {' '}— {c.service_name} • {c.customer_name} • {brDate(c.booking_date)}
                        <span className="block text-xs text-stone-400">
                          {brl(c.amount_cents)} ({String(c.rate_percent).replace('.', ',')}%) •{' '}
                          {c.status === 'paid' ? 'Paga' : 'A pagar'}
                        </span>
                      </span>
                      <button
                        onClick={() => toggleCommissionPaid(c)}
                        className={`text-xs font-semibold rounded-full px-3 py-1.5 shrink-0 ${c.status === 'paid' ? 'bg-stone-200 text-stone-700' : 'bg-green-600 text-white'}`}
                      >
                        {c.status === 'paid' ? 'Desfazer' : 'Marcar como paga'}
                      </button>
                    </div>
                  ))}
                  {commissions.length === 0 && (
                    <p className="text-sm text-stone-500">Nenhuma comissão no período.</p>
                  )}
                </div>
                  </>
                )}

                {nav === 'entradas' && entSub === 'fechamento' && (
                  <>
                <h3 className="font-semibold text-stone-900 mb-3">Fechamento de caixa</h3>
                <p className="text-xs text-stone-500 mb-3">
                  Confere o que o caixa deveria ter (entradas menos saídas do período) com o
                  que foi contado no fim do dia. A diferença fica registrada.
                </p>
                <form onSubmit={submitClosureForm} className="admin-card p-4 mb-4">
                  <p className="text-sm text-stone-600 mb-3">
                    Período: <span className="font-semibold text-stone-900">{brDate(cashFrom)} a {brDate(cashTo)}</span>
                    {' '}• Esperado: <span className="font-semibold text-stone-900">{brl(financeSummary?.balance ?? 0)}</span>
                  </p>
                  <label className="block mb-3">
                    <span className="admin-label">Valor contado no caixa (R$) *</span>
                    <input
                      value={closureForm.counted}
                      onChange={(e) => setClosureForm({ ...closureForm, counted: e.target.value })}
                      placeholder="0,00"
                      inputMode="decimal"
                      className="mt-1 admin-input"
                    />
                  </label>
                  <label className="block mb-4">
                    <span className="admin-label">Observação</span>
                    <input
                      value={closureForm.note}
                      onChange={(e) => setClosureForm({ ...closureForm, note: e.target.value })}
                      className="mt-1 admin-input"
                    />
                  </label>
                  <button type="submit" className="w-full admin-btn-primary">
                    Registrar fechamento
                  </button>
                  {lastClosure && (
                    <p className="text-sm mt-3">
                      Último fechamento: esperado {brl(lastClosure.expected)} • diferença{' '}
                      <span className={`font-semibold ${lastClosure.difference === 0 ? 'text-green-700' : 'text-red-700'}`}>
                        {brl(lastClosure.difference)}
                      </span>
                    </p>
                  )}
                </form>
                <div className="space-y-2">
                  {cashClosures.map((cl) => (
                    <div key={cl.id} className="admin-card px-4 py-2.5 text-sm">
                      <span className="font-semibold text-stone-900">
                        {brDate(cl.start_date)} a {brDate(cl.end_date)}
                      </span>
                      {' '}— esperado {brl(cl.expected_cents)} • contado {brl(cl.counted_cents)} • diferença{' '}
                      <span className={`font-semibold ${cl.difference_cents === 0 ? 'text-green-700' : 'text-red-700'}`}>
                        {brl(cl.difference_cents)}
                      </span>
                      {cl.note && <span className="block text-xs text-stone-400">{cl.note}</span>}
                    </div>
                  ))}
                  {cashClosures.length === 0 && (
                    <p className="text-sm text-stone-500">Nenhum fechamento registrado.</p>
                  )}
                </div>
                  </>
                )}
              </>
            )}
          </section>
        )}

        {/* CLIENTES (+ QR, que fica em Página de Agendamento) */}
        {(nav === 'clientes' || nav === 'pagina') && (
          <section className="mt-5">
            {nav === 'clientes' && (
              <SubTabs
                items={[['adicionar', 'Adicionar cliente'], ['lista', 'Lista de todos os clientes'], ['top-faturamento', 'Top clientes por faturamento'], ['top-frequencia', 'Top clientes por frequência'], ['sumidos', 'Clientes sumidos'], ['furam', 'Clientes que furam a agenda']]}
                value={cliSub}
                onChange={(v) => setCliSub(v as typeof cliSub)}
              />
            )}
            {nav === 'clientes' && cliSub === 'adicionar' && (
              <div>
                <h2 className="font-semibold text-stone-900 text-lg mb-1">Adicionar cliente</h2>
                <p className="text-xs text-stone-500 mb-4">
                  A tabela de clientes não tem CPF, endereço nem observações — esses campos não
                  existem no cadastro.
                </p>
                <form onSubmit={submitClientForm}>
                  <p className="admin-group-title">Dados pessoais</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                    <label className="block">
                      <span className="admin-label">Nome *</span>
                      <input
                        value={clientForm.firstName}
                        onChange={(e) => setClientForm({ ...clientForm, firstName: e.target.value })}
                        className="mt-1 admin-input"
                      />
                    </label>
                    <label className="block">
                      <span className="admin-label">Sobrenome</span>
                      <input
                        value={clientForm.lastName}
                        onChange={(e) => setClientForm({ ...clientForm, lastName: e.target.value })}
                        className="mt-1 admin-input"
                      />
                    </label>
                  </div>
                  <label className="block mb-3">
                    <span className="admin-label">WhatsApp *</span>
                    <input
                      value={clientForm.phone}
                      onChange={(e) => setClientForm({ ...clientForm, phone: e.target.value })}
                      placeholder="(21) 99999-9999"
                      inputMode="tel"
                      className="mt-1 admin-input"
                    />
                  </label>
                  <label className="block mb-3">
                    <span className="admin-label">E-mail</span>
                    <input
                      value={clientForm.email}
                      onChange={(e) => setClientForm({ ...clientForm, email: e.target.value })}
                      type="email"
                      className="mt-1 admin-input"
                    />
                  </label>
                  <label className="block mb-4">
                    <span className="admin-label">Data de aniversário</span>
                    <input
                      type="date"
                      value={clientForm.birthday}
                      onChange={(e) => setClientForm({ ...clientForm, birthday: e.target.value })}
                      className="mt-1 admin-input"
                    />
                  </label>
                  <div className="sticky bottom-0 bg-white py-3 mt-4 flex gap-2 border-t border-stone-200">
                    <button
                      type="submit"
                      disabled={clientSaving}
                      className="flex-1 admin-btn-primary"
                    >
                      {clientSaving ? 'Salvando...' : 'Salvar cliente'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCliSub('lista')}
                      className="flex-1 admin-btn-secondary"
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              </div>
            )}
            {nav === 'clientes' && cliSub === 'lista' && (
              <>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="font-semibold text-stone-900">Clientes cadastradas ({registeredClients.length})</h2>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setCliSub('adicionar')}
                  className="admin-btn-primary"
                >
                  + Novo Cliente
                </button>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="admin-btn-secondary"
                >
                  Importar clientes
                </button>
                <button
                  onClick={handleExport}
                  className="admin-btn-secondary"
                >
                  Exportar clientes
                </button>
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) handleImportFile(file);
              }}
            />
            <p className="text-xs text-stone-500 mb-3">
              Importe o CSV exportado do Agenda Ágil (ou de planilha no mesmo formato) para trazer a base de clientes. A exportação baixa o mesmo formato.
            </p>
            {!clientsAvailable ? (
              <p className="text-sm text-stone-600 admin-card p-4 mb-4">
                {clientsError || 'Lista de clientes ainda não liberada.'}
              </p>
            ) : (
              <>
                {importPreview && (
                  <div className="admin-card border-gold-300 p-4 mb-4">
                    <p className="font-semibold text-stone-900 mb-1">Prévia da importação — {importPreview.fileName}</p>
                    <p className="text-sm text-stone-600">
                      {importPreview.total} linha(s) no arquivo •{' '}
                      <span className="font-semibold text-green-700">{importPreview.newRows.length} nova(s)</span> •{' '}
                      {importPreview.duplicates} já cadastrada(s) • {importPreview.invalid.length} inválida(s)
                    </p>
                    {importPreview.invalid.length > 0 && (
                      <ul className="text-xs text-red-700 mt-2 space-y-0.5">
                        {importPreview.invalid.slice(0, 5).map((inv) => (
                          <li key={inv.line}>Linha {inv.line}: {inv.reason}</li>
                        ))}
                        {importPreview.invalid.length > 5 && (
                          <li>...e mais {importPreview.invalid.length - 5}</li>
                        )}
                      </ul>
                    )}
                    <p className="text-xs text-stone-500 mt-2">
                      Só as novas serão importadas. Duplicadas (mesmo WhatsApp) e inválidas são puladas.
                    </p>
                    <div className="flex gap-2 mt-3">
                      <button
                        onClick={confirmImport}
                        disabled={importing || importPreview.newRows.length === 0}
                        className="flex-1 admin-btn-primary text-sm disabled:bg-stone-300"
                      >
                        {importing ? 'Importando...' : `Confirmar importação (${importPreview.newRows.length})`}
                      </button>
                      <button
                        onClick={() => setImportPreview(null)}
                        className="flex-1 admin-btn-secondary"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
                <input
                  value={clientSearch}
                  onChange={(e) => {
                    setClientSearch(e.target.value);
                    setCliPage(1);
                  }}
                  placeholder="Buscar por nome ou WhatsApp..."
                  className="admin-input mb-3"
                />
                <div className="admin-card overflow-x-auto mb-6">
                  <table className="admin-table min-w-[560px]">
                    <thead>
                      <tr>
                        <th>Cliente</th>
                        <th>WhatsApp</th>
                        <th className="text-right">Agendamentos</th>
                        <th className="text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageClients.map((c) => {
                        const digits = c.phone.replace(/\D/g, '');
                        const wa = `https://wa.me/${digits.startsWith('55') ? digits : `55${digits}`}`;
                        return (
                          <tr key={c.id}>
                            <td>
                              <div className="flex items-center gap-3">
                                <span className="w-10 h-10 shrink-0 rounded-full bg-gold-100 text-gold-800 text-sm font-bold flex items-center justify-center">
                                  {initialsOf(c.name)}
                                </span>
                                <span className="min-w-0">
                                  <span className="block font-semibold text-stone-900">{c.name}</span>
                                  <span className="block text-xs text-stone-500">
                                    {[c.email, c.birthday ? `nasc. ${brDate(c.birthday)}` : '']
                                      .filter(Boolean)
                                      .join(' • ') || '—'}
                                  </span>
                                </span>
                              </div>
                            </td>
                            <td className="text-stone-600 whitespace-nowrap">{c.phone}</td>
                            <td className="text-right">
                              <span className="admin-badge bg-gold-100 text-gold-800">
                                {c.total_bookings} agendamento(s)
                              </span>
                            </td>
                            <td className="text-right">
                              <a
                                href={wa}
                                target="_blank"
                                rel="noreferrer"
                                className="text-xs font-semibold text-gold-700 whitespace-nowrap"
                              >
                                WhatsApp →
                              </a>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {filteredClients.length > CLI_PAGE_SIZE && (
                  <div className="flex items-center justify-between gap-2 mb-6">
                    <p className="text-xs text-stone-500">
                      Mostrando {(cliPageSafe - 1) * CLI_PAGE_SIZE + 1}–
                      {Math.min(cliPageSafe * CLI_PAGE_SIZE, filteredClients.length)} de {filteredClients.length}
                    </p>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setCliPage((p) => Math.max(1, p - 1))}
                        disabled={cliPageSafe <= 1}
                        className="admin-btn-secondary px-3 py-1.5 text-xs"
                      >
                        ‹ Anterior
                      </button>
                      <button
                        onClick={() => setCliPage((p) => Math.min(cliPages, p + 1))}
                        disabled={cliPageSafe >= cliPages}
                        className="admin-btn-secondary px-3 py-1.5 text-xs"
                      >
                        Próxima ›
                      </button>
                    </div>
                  </div>
                )}
                {filteredClients.length === 0 && (
                  <p className="text-sm text-stone-500">
                    {registeredClients.length === 0 ? 'Nenhuma cliente cadastrada ainda.' : 'Nenhuma cliente encontrada.'}
                  </p>
                )}
              </>
            )}
              </>
            )}

            {nav === 'pagina' && (
              <>
            <h2 className="font-semibold text-stone-900 mb-3">QR da página pública</h2>
            <div className="admin-card p-4 mb-6 text-center">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="QR code da página de agendamento" className="w-48 h-48 mx-auto" />
              ) : (
                <p className="text-sm text-stone-500 py-10">Gerando QR...</p>
              )}
              <p className="text-sm text-stone-600 mt-2 break-all">{window.location.origin}</p>
              <p className="text-xs text-stone-400 mt-1">
                Imprima e cole no estúdio ou coloque na bio do Instagram — a cliente aponta
                a câmera e cai direto na página de agendamento.
              </p>
              <div className="flex gap-2 mt-3">
                <a
                  href={qrDataUrl || undefined}
                  download="qr-agendamento-rafinha.png"
                  className={`flex-1 admin-btn-primary ${qrDataUrl ? '' : 'opacity-50 pointer-events-none'}`}
                >
                  Baixar QR (PNG)
                </a>
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(window.location.origin).then(() => flash('Link copiado.'));
                  }}
                  className="flex-1 admin-btn-secondary"
                >
                  Copiar link
                </button>
              </div>
            </div>
              </>
            )}

            {nav === 'clientes' && cliSub === 'lista' && (
              <>
            <h2 className="font-semibold text-stone-900 mb-3">Clientes bloqueadas</h2>
            <p className="text-xs text-stone-500 mb-3">
              Uma cliente bloqueada não consegue agendar pelo site — vê um aviso para falar
              com o estúdio. A admin ainda pode agendar para ela.
            </p>
            {!blockedAvailable ? (
              <p className="text-sm text-stone-600 admin-card p-4 mb-4">
                {blockedError || 'Bloqueio ainda não liberado.'}
              </p>
            ) : (
              <>
                <form onSubmit={submitBlockForm} className="admin-card p-4 mb-4">
                  <label className="block mb-3">
                    <span className="admin-label">Nome da cliente *</span>
                    <input
                      value={blockForm.customer_name}
                      onChange={(e) => setBlockForm({ ...blockForm, customer_name: e.target.value })}
                      placeholder="Nome da cliente"
                      className="mt-1 admin-input"
                    />
                  </label>
                  <label className="block mb-3">
                    <span className="admin-label">WhatsApp *</span>
                    <input
                      value={blockForm.customer_phone}
                      onChange={(e) => setBlockForm({ ...blockForm, customer_phone: e.target.value })}
                      placeholder="(21) 99999-9999"
                      inputMode="tel"
                      className="mt-1 admin-input"
                    />
                  </label>
                  <label className="block mb-4">
                    <span className="admin-label">Motivo</span>
                    <input
                      value={blockForm.reason}
                      onChange={(e) => setBlockForm({ ...blockForm, reason: e.target.value })}
                      placeholder="Ex.: 3 faltas seguidas sem aviso"
                      className="mt-1 admin-input"
                    />
                  </label>
                  <button type="submit" className="w-full bg-red-600 text-white font-semibold rounded-full py-2.5">
                    Bloquear cliente
                  </button>
                </form>
                <div className="space-y-2 mb-6">
                  {blockedClients.map((c) => (
                    <div key={c.id} className="admin-card px-4 py-2.5 text-sm flex items-center justify-between gap-2">
                      <span>
                        <span className="font-semibold text-stone-900">{c.customer_name}</span>
                        <span className="block text-xs text-stone-400">
                          {`${c.customer_phone} • desde ${new Date(c.blocked_at).toLocaleDateString('pt-BR')}${c.reason ? ` • ${c.reason}` : ''}`}
                        </span>
                      </span>
                      <button
                        onClick={() => handleUnblock(c.id, c.customer_name)}
                        className="text-sm font-semibold text-gold-700 shrink-0"
                      >
                        Desbloquear
                      </button>
                    </div>
                  ))}
                  {blockedClients.length === 0 && (
                    <p className="text-sm text-stone-500 mb-6">Nenhuma cliente bloqueada.</p>
                  )}
                </div>
              </>
            )}
              </>
            )}

            {(cliSub === 'top-faturamento' || cliSub === 'top-frequencia') && nav === 'clientes' && (
              <div className="space-y-2">
                {(() => {
                  const byCustomer = new Map<string, { name: string; count: number; revenue: number }>();
                  for (const b of rangeBookings) {
                    const entry = byCustomer.get(b.customer_phone) ?? { name: b.customer_name, count: 0, revenue: 0 };
                    entry.count += 1;
                    if (b.status === 'completed') entry.revenue += priceOf(b);
                    byCustomer.set(b.customer_phone, entry);
                  }
                  const rows = [...byCustomer.values()].sort((a, b) =>
                    cliSub === 'top-faturamento' ? b.revenue - a.revenue : b.count - a.count,
                  );
                  if (rows.length === 0)
                    return <p className="text-sm text-stone-500">Sem agendamentos no período.</p>;
                  return rows.slice(0, 20).map((r, i) => (
                    <div
                      key={r.name}
                      className="admin-card px-4 py-3 text-sm flex items-center justify-between gap-3"
                    >
                      <span>
                        <span className="font-semibold text-stone-900">
                          {i + 1}. {r.name}
                        </span>
                        <span className="block text-xs text-stone-500">{r.count} agendamento(s) no período</span>
                      </span>
                      <span className="font-semibold text-gold-700 shrink-0">{brl(r.revenue)}</span>
                    </div>
                  ));
                })()}
                <p className="text-xs text-stone-400">Ranking do período selecionado em Agendamentos.</p>
              </div>
            )}

            {(cliSub === 'furam' || cliSub === 'sumidos') && nav === 'clientes' && (
              <>
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-stone-900">Faltosos e perdidos</h2>
              <select
                value={clientDays}
                onChange={(e) => {
                  const days = Number(e.target.value);
                  setClientDays(days);
                  loadClients(days);
                }}
                className="admin-input w-auto rounded-full px-3 py-1.5 text-sm font-semibold"
              >
                <option value={30}>Últimos 30 dias</option>
                <option value={60}>Últimos 60 dias</option>
                <option value={90}>Últimos 90 dias</option>
              </select>
            </div>
            {cliSub === 'furam' && (
              <>
            <h3 className="font-semibold text-stone-900 mb-2">Não compareceram ({noShowClients.length})</h3>
            <div className="space-y-2 mb-6">
              {noShowClients.map((c) => (
                <div key={c.customer_phone} className="admin-card px-4 py-2.5 text-sm">
                  <span className="font-semibold text-stone-900">{c.customer_name}</span>
                  {' '}— {c.total}x • última falta em {brDate(c.last_date)} ({c.last_service})
                </div>
              ))}
              {noShowClients.length === 0 && (
                <p className="text-sm text-stone-500">Nenhuma falta no período.</p>
              )}
            </div>
              </>
            )}
            {cliSub === 'sumidos' && (
              <>
            <h3 className="font-semibold text-stone-900 mb-2">
              Perdidos — sem vir há mais de {clientDays} dias ({lostClients.length})
            </h3>
            <p className="text-xs text-stone-500 mb-3">
              Clientes cuja última visita passou do prazo e sem agendamento futuro.
              Chame no WhatsApp para recuperar.
            </p>
            <div className="space-y-2">
              {lostClients.map((c) => (
                <div key={c.customer_phone} className="admin-card px-4 py-2.5 text-sm flex items-center justify-between gap-2">
                  <span>
                    <span className="font-semibold text-stone-900">{c.customer_name}</span>
                    <span className="block text-xs text-stone-400">
                      Última visita {brDate(c.last_date)} ({c.last_service}) • {c.total_bookings} agendamento(s) no total
                    </span>
                  </span>
                  <a
                    href={lostClientWhatsAppUrl(c)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-semibold bg-green-600 text-white rounded-md px-3 py-1.5 shrink-0"
                  >
                    Chamar no WhatsApp
                  </a>
                </div>
              ))}
              {lostClients.length === 0 && (
                <p className="text-sm text-stone-500">Nenhuma cliente perdida no período.</p>
              )}
            </div>
              </>
            )}
              </>
            )}
          </section>
        )}

        {nav === 'profissionais' && proSub === 'todos' && (
          <section className="mt-5">
            <SubTabs
              items={[['todos', 'Todos os profissionais'], ['comissoes', 'Comissões']]}
              value={proSub}
              onChange={(v) => setProSub(v as typeof proSub)}
            />
            {editingProfessional === null ? (
              <>
            <p className="text-xs text-stone-400 mb-3">
              Cada serviço pertence a uma profissional. Desativar uma profissional tira os
              serviços dela do site até ela voltar.
            </p>
            <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0">
              {professionals.map((p) => (
                <div key={p.id} className="admin-card p-4 flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-stone-900">
                      {p.name}{' '}
                      {p.active === false && (
                        <span className="admin-badge bg-stone-200 text-stone-600">inativa</span>
                      )}
                    </p>
                    {p.title && <p className="text-sm text-stone-500">{p.title}</p>}
                    {p.whatsapp && (
                      <p className="text-sm text-stone-500">WhatsApp: {maskPhone(p.whatsapp)}</p>
                    )}
                    {p.address && (
                      <p className="text-sm text-stone-500">Endereço: {p.address}</p>
                    )}
                  </div>
                  <button onClick={() => openProfessionalForm(p)} className="text-sm font-semibold text-gold-700 shrink-0">
                    Editar
                  </button>
                </div>
              ))}
              {professionals.length === 0 && (
                <p className="text-sm text-stone-500">Nenhuma profissional cadastrada.</p>
              )}
              <button
                onClick={() => openProfessionalForm()}
                className="min-h-24 rounded-2xl border-2 border-dashed border-stone-300 text-stone-500 font-semibold text-sm hover:border-gold-500 hover:text-gold-700"
              >
                + Adicionar profissional
              </button>
            </div>
              </>
            ) : (
              <div>
                <div className="flex items-center gap-3 mb-4">
                  <button
                    onClick={() => setEditingProfessional(null)}
                    className="text-sm font-semibold text-gold-700"
                  >
                    ‹ Voltar
                  </button>
                  <h2 className="font-semibold text-stone-900 text-lg">
                    {editingProfessional.id ? 'Editar profissional' : 'Nova profissional'}
                  </h2>
                </div>
                <form onSubmit={submitProfessionalForm}>
                <p className="admin-group-title">Informações gerais</p>
                <label className="block mb-3">
                  <span className="admin-label">Nome *</span>
                  <input
                    value={professionalForm.name}
                    onChange={(e) => setProfessionalForm({ ...professionalForm, name: e.target.value })}
                    placeholder="Ex.: Ana Souza"
                    className="mt-1 admin-input"
                  />
                </label>
                <label className="block mb-3">
                  <span className="admin-label">Cargo / especialidade</span>
                  <input
                    value={professionalForm.title}
                    onChange={(e) => setProfessionalForm({ ...professionalForm, title: e.target.value })}
                    placeholder="Ex.: Lash designer"
                    className="mt-1 admin-input"
                  />
                </label>
                <label className="block mb-3">
                  <span className="admin-label">WhatsApp da profissional</span>
                  <input
                    value={professionalForm.whatsapp}
                    onChange={(e) => setProfessionalForm({ ...professionalForm, whatsapp: maskPhone(e.target.value) })}
                    placeholder="(21) 99999-8888"
                    inputMode="tel"
                    className="mt-1 admin-input"
                  />
                  <span className="text-xs text-stone-500">
                    É para este número que vai a mensagem de confirmação dos agendamentos
                    dela. Sem ele, o botão de confirmar aponta para o WhatsApp do estúdio.
                  </span>
                </label>
                <div className="border-t border-stone-200 pt-3 mb-3">
                  <p className="admin-group-title">Localização do estúdio</p>
                  {!locationAvailable && (
                    <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mt-2">
                      Para salvar o endereço, aplique o SQL de db/migrations/2026-12-08-localizacao-profissional.sql
                      no banco primeiro — os campos abaixo estão travados até lá. O site continua mostrando o endereço
                      atual enquanto isso.
                    </p>
                  )}
                  <label className="block mt-2">
                    <span className="text-sm text-stone-700">Endereço</span>
                    <input
                      value={professionalForm.address}
                      onChange={(e) => setProfessionalForm({ ...professionalForm, address: e.target.value })}
                      placeholder="Ex.: Rua das Flores, 123 — Jardim Primavera, Duque de Caxias (RJ)"
                      disabled={!locationAvailable}
                      className="mt-1 admin-input disabled:bg-stone-100 disabled:text-stone-400"
                    />
                    <span className="text-xs text-stone-500">
                      É este endereço que aparece no site (entrada e rodapé) e nos lembretes de WhatsApp.
                    </span>
                  </label>
                  <label className="block mt-2">
                    <span className="text-sm text-stone-700">Link do Google Maps</span>
                    <input
                      value={professionalForm.maps_url}
                      onChange={(e) => setProfessionalForm({ ...professionalForm, maps_url: e.target.value })}
                      placeholder="Cole o link do Google Maps do estúdio"
                      inputMode="url"
                      disabled={!locationAvailable}
                      className="mt-1 admin-input disabled:bg-stone-100 disabled:text-stone-400"
                    />
                    <span className="text-xs text-stone-500">
                      É para onde vai o botão "Localização" do site. Sem ele, o botão não aparece.
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      captureLocationInto(
                        (patch) => setProfessionalForm((f) => mergeLocationPatch(f, patch)),
                        setLocationMessage,
                      )
                    }
                    disabled={!locationAvailable || locating}
                    className="mt-3 w-full admin-btn-secondary border-gold-500 text-gold-700"
                  >
                    {locating ? 'Buscando sua localização…' : '📍 Usar minha localização atual'}
                  </button>
                  <span className="text-xs text-stone-500 block mt-1">
                    Estando no estúdio, toque para capturar o ponto exato: o celular pede permissão, monta o link
                    do Maps e sugere o endereço. Confira o endereço sugerido antes de salvar.
                  </span>
                  {locationMessage && (
                    <p className="text-xs text-stone-600 bg-stone-100 rounded-xl px-3 py-2 mt-2">{locationMessage}</p>
                  )}
                  {(professionalForm.latitude || professionalForm.longitude) && (
                    <p className="text-xs text-stone-500 mt-2">
                      Ponto salvo: {professionalForm.latitude || '—'}, {professionalForm.longitude || '—'}
                    </p>
                  )}
                </div>
                <label className="block mb-3">
                  <span className="admin-label">Ordem de exibição</span>
                  <input
                    value={professionalForm.sort_order}
                    onChange={(e) => setProfessionalForm({ ...professionalForm, sort_order: e.target.value })}
                    placeholder="1"
                    inputMode="numeric"
                    className="mt-1 admin-input"
                  />
                </label>
                <label className="block mb-3">
                  <span className="admin-label">Comissão por atendimento concluído (%)</span>
                  <input
                    value={professionalForm.commission_rate}
                    onChange={(e) => setProfessionalForm({ ...professionalForm, commission_rate: e.target.value })}
                    placeholder="0"
                    inputMode="decimal"
                    className="mt-1 admin-input"
                  />
                  <span className="text-xs text-stone-500">
                    % do valor cheio do serviço, gerada sozinha ao concluir o atendimento. 0 = sem comissão.
                  </span>
                </label>
                <label className="flex items-center gap-2 text-sm text-stone-700 mb-4">
                  <input
                    type="checkbox"
                    checked={professionalForm.active}
                    onChange={(e) => setProfessionalForm({ ...professionalForm, active: e.target.checked })}
                  />
                  Profissional ativa (aparece no site)
                </label>
                <div className="sticky bottom-0 bg-white py-3 mt-4 flex gap-2 border-t border-stone-200">
                  <button type="submit" className="flex-1 admin-btn-primary">
                    Salvar
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingProfessional(null)}
                    className="flex-1 admin-btn-secondary"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
              </div>
            )}
          </section>
        )}

        {/* HORÁRIOS */}
        {nav === 'horarios' && (
          <section className="mt-5">
            <h2 className="font-semibold text-stone-900 mb-3">Dias e horários de atendimento</h2>
            <div className="space-y-2">
              {hours.map((h) => (
                <div key={h.weekday} className="admin-card p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-stone-800">{WEEKDAYS_FULL[h.weekday]}</span>
                    <label className="flex items-center gap-1.5 text-sm shrink-0">
                      <input
                        type="checkbox"
                        checked={h.is_open}
                        onChange={(e) =>
                          setHours(hours.map((x) => (x.weekday === h.weekday ? { ...x, is_open: e.target.checked } : x)))
                        }
                      />
                      Aberto
                    </label>
                  </div>
                  <div className="flex items-center gap-2 mt-2.5">
                    <input
                      type="time"
                      value={h.start_time}
                      disabled={!h.is_open}
                      onChange={(e) =>
                        setHours(hours.map((x) => (x.weekday === h.weekday ? { ...x, start_time: e.target.value } : x)))
                      }
                      className="flex-1 min-w-0 rounded-lg border border-stone-300 px-2 py-1.5 text-sm disabled:opacity-40"
                    />
                    <span className="text-sm text-stone-400 shrink-0">às</span>
                    <input
                      type="time"
                      value={h.end_time}
                      disabled={!h.is_open}
                      onChange={(e) =>
                        setHours(hours.map((x) => (x.weekday === h.weekday ? { ...x, end_time: e.target.value } : x)))
                      }
                      className="flex-1 min-w-0 rounded-lg border border-stone-300 px-2 py-1.5 text-sm disabled:opacity-40"
                    />
                  </div>
                </div>
              ))}
            </div>
            <button onClick={submitHours} className="mt-4 w-full admin-btn-primary">
              Salvar horários
            </button>
          </section>
        )}

        {/* FINANCEIRO */}
        {((nav === 'agendamentos' && agSub !== 'recorrencias') || (nav === 'relatorios' && finSub === 'conciliacao')) && (
          <section className="mt-5">
            {nav === 'agendamentos' && (
              <SubTabs
                items={[['todos', 'Todos'], ['recorrencias', 'Recorrências'], ['indicadores', 'Indicadores']]}
                value={agSub}
                onChange={(v) => setAgSub(v as typeof agSub)}
              />
            )}
            {nav === 'relatorios' && (
              <SubTabs
                items={[['balanco', 'Balanço'], ['servico', 'Por serviço'], ['pagamento', 'Por pagamento'], ['conciliacao', 'Conciliação'], ['classificacao', 'Por classificação']]}
                value={finSub}
                onChange={(v) => setFinSub(v as typeof finSub)}
              />
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="font-semibold text-stone-900">
                {rangeFrom && rangeTo
                  ? `${brDate(rangeFrom)} a ${brDate(rangeTo)}`
                  : 'Faturamento'}
              </h2>
              <div className="flex flex-wrap gap-2 shrink-0">
                <button
                  onClick={exportCsv}
                  disabled={rangeBookings.length === 0}
                  className="admin-btn-secondary px-3 py-1.5 text-xs"
                >
                  Exportar CSV
                </button>
                <button onClick={openDrawer} className="admin-btn-primary px-3 py-1.5 text-xs">
                  + Novo agendamento
                </button>
              </div>
            </div>
            <div className="flex gap-2 flex-wrap mb-3">
              {(
                [
                  ['hoje', 'Hoje'],
                  ['semana', 'Semana'],
                  ['mes', 'Mês'],
                  ['mes_anterior', 'Mês anterior'],
                  ['personalizado', 'Personalizado'],
                ] as [Period, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => applyPeriod(key)}
                  className={`px-3.5 py-1.5 rounded-full text-sm font-semibold whitespace-nowrap ${
                    period === key ? 'bg-gold-100 text-gold-800 border border-gold-500' : 'bg-white border border-stone-200 text-stone-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex gap-2 flex-wrap mb-3">
              {(
                [
                  ['todos', 'Todos'],
                  ['pending', 'Aguardando sinal'],
                  ['confirmed', 'Confirmado'],
                  ['completed', 'Concluído'],
                  ['cancelled', 'Cancelado'],
                  ['no_show', 'Não compareceu'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setAgStatus(key)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap ${
                    agStatus === key ? 'bg-gold-100 text-gold-800 border border-gold-500' : 'bg-white border border-stone-300 text-stone-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {period === 'personalizado' && (
              <div className="flex items-end gap-2 mb-3">
                <label className="text-xs font-semibold text-stone-600">
                  De
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="mt-1 admin-input py-2"
                  />
                </label>
                <label className="text-xs font-semibold text-stone-600">
                  Até
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="mt-1 admin-input py-2"
                  />
                </label>
                <button
                  onClick={() => applyPeriod('personalizado')}
                  className="admin-btn-primary"
                >
                  Aplicar
                </button>
              </div>
            )}
            {loadingRange && <p className="text-sm text-stone-500 mb-3">Carregando...</p>}

            {nav === 'agendamentos' && agSub === 'indicadores' && (
              <>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="admin-card p-4 text-center">
                <p className="text-xs text-stone-500">Faturamento</p>
                {rangeLoading ? (
                  <p className="font-display font-semibold text-lg text-stone-400">Carregando…</p>
                ) : (
                  <p className="font-display font-semibold text-2xl text-green-700">{brl(faturamentoCents)}</p>
                )}
              </div>
              <div className="admin-card p-4 text-center">
                <p className="text-xs text-stone-500">Sinais recebidos</p>
                {rangeLoading ? (
                  <p className="font-display font-semibold text-lg text-stone-400">Carregando…</p>
                ) : (
                  <p className="font-display font-semibold text-2xl text-gold-700">{brl(sinaisRecebidosCents)}</p>
                )}
              </div>
              <div className="admin-card p-4 text-center">
                <p className="text-xs text-stone-500">A receber no estúdio</p>
                {rangeLoading ? (
                  <p className="font-display font-semibold text-lg text-stone-400">Carregando…</p>
                ) : (
                  <p className="font-display font-semibold text-2xl text-gold-700">{brl(aReceberCents)}</p>
                )}
              </div>
              <div className="admin-card p-4 text-center">
                <p className="text-xs text-stone-500">Ticket médio</p>
                {rangeLoading ? (
                  <p className="font-display font-semibold text-lg text-stone-400">Carregando…</p>
                ) : (
                  <p className="font-display font-semibold text-lg">{brl(ticketMedioCents)}</p>
                )}
              </div>
            </div>
            <p className="text-xs text-stone-500 mt-3">
              {rangeLoading ? (
                'Carregando…'
              ) : (
                <>
                  {rangeBookings.length} agendamento(s) • {countByStatus('completed')} concluído(s) •{' '}
                  {countByStatus('cancelled')} cancelado(s) • {countByStatus('no_show')} não compareceu(ram) •{' '}
                  {pendingCount} aguardando sinal.
                </>
              )}
            </p>
            <p className="text-xs text-stone-400 mt-1">
              Faturamento = soma do preço dos serviços concluídos. O restante é recebido no
              dia, no estúdio — este painel não controla esse recebimento.
            </p>

            <h3 className="font-semibold text-stone-900 mt-6 mb-2">Faturamento por dia</h3>
            {rangeLoading ? (
              <p className="text-sm text-stone-500">Carregando…</p>
            ) : chartData.length === 0 ? (
              <p className="text-sm text-stone-500">
                Sem serviços concluídos neste período — marque os atendimentos como
                "Concluído" na aba Agenda para o faturamento aparecer.
              </p>
            ) : (
              <div className="admin-card p-4">
                <svg
                  viewBox="0 0 600 190"
                  className="w-full"
                  role="img"
                  aria-label="Gráfico de faturamento por dia"
                >
                  {chartData.map((d, i) => {
                    const barW = Math.max(14, Math.min(48, 560 / chartData.length - 6));
                    const x = 20 + i * (560 / chartData.length) + (560 / chartData.length - barW) / 2;
                    const h = chartMax > 0 ? Math.max(4, (d.value / chartMax) * 130) : 0;
                    return (
                      <g key={d.key}>
                        <rect x={x} y={150 - h} width={barW} height={h} rx={3} fill="#B8923A" />
                        <text x={x + barW / 2} y={145 - h} textAnchor="middle" fontSize="10" fill="#2A1D14">
                          {d.value >= 1000 ? `R$ ${(d.value / 100).toFixed(0)}` : ''}
                        </text>
                        <text x={x + barW / 2} y={168} textAnchor="middle" fontSize="10" fill="#78716c">
                          {d.label}
                        </text>
                      </g>
                    );
                  })}
                  <line x1="10" y1="150" x2="590" y2="150" stroke="#e7e5e4" strokeWidth="1" />
                </svg>
                <p className="text-xs text-stone-500 text-center">
                  {chartData.length > 1
                    ? `Total no período: ${brl(faturamentoCents)}`
                    : `Total em ${brDate(rangeFrom)}: ${brl(faturamentoCents)}`}
                </p>
              </div>
            )}

            <h3 className="font-semibold text-stone-900 mt-6 mb-2">Serviços mais agendados</h3>
            {serviceRanking.length === 0 ? (
              <p className="text-sm text-stone-500">Sem serviços concluídos neste período.</p>
            ) : (
              <div className="space-y-2">
                {serviceRanking.map((s, i) => (
                  <div
                    key={s.name}
                    className="admin-card px-4 py-3 flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="min-w-0">
                      <strong className="text-stone-900">{i + 1}. {s.name}</strong>
                      <span className="block text-xs text-stone-500">
                        {s.count} agendamento(s) concluído(s)
                      </span>
                    </span>
                    <span className="font-semibold text-gold-700 shrink-0">{brl(s.revenue)}</span>
                  </div>
                ))}
              </div>
            )}
              </>
            )}
            {nav === 'relatorios' && finSub === 'conciliacao' && (
              <>
            <h3 className="font-semibold text-stone-900 mt-6 mb-2">Repasses</h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="admin-card p-4 text-center">
                <p className="text-xs text-stone-500">Sinais a repassar</p>
                <p className="font-display font-semibold text-2xl text-amber-700">{brl(toPayoutCents)}</p>
              </div>
              <div className="admin-card p-4 text-center">
                <p className="text-xs text-stone-500">Já repassado</p>
                <p className="font-display font-semibold text-2xl text-green-700">{brl(paidOutCents)}</p>
              </div>
              <div className="admin-card p-4 text-center">
                <p className="text-xs text-stone-500">Taxas de serviço</p>
                <p className="font-display font-semibold text-2xl text-gold-700">{brl(totalFeesCents)}</p>
              </div>
              <div className="admin-card p-4 text-center">
                <p className="text-xs text-stone-500">Estornos</p>
                <p className="font-display font-semibold text-lg text-red-700">{brl(totalRefundsCents)}</p>
              </div>
            </div>
            <p className="text-xs text-stone-400 mt-3">
              Os sinais entram na conta do administrador e precisam ser repassados à Rafinha.
            </p>

            <h3 className="font-semibold text-stone-900 mt-6 mb-2">Pagamentos aprovados — repasse</h3>
            {payoutError && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl px-4 py-3 mb-3">
                {payoutError}
              </div>
            )}
            <div className="space-y-2">
              {approvedPayments.map((b) => {
                const refunded = isRefunded(b);
                const passed = b.payout_status === 'repassado';
                const fee = feeOf(b);
                return (
                  <div key={b.booking_id} className="admin-card px-4 py-3 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-stone-900">{b.customer_name} • {b.service_name}</p>
                        {b.professional_name && (
                          <p className="text-stone-500">com {b.professional_name}</p>
                        )}
                        <p className="text-stone-500">
                          {formatDateShort(b.booking_date)} às {b.start_time}
                        </p>
                        <p className="text-stone-600 mt-1">
                          Sinal {brl(b.deposit_amount_cents)}
                          {fee > 0 && <> • Taxa {brl(fee)}</>}
                          {' • '}Total pago{' '}
                          <strong className="text-stone-900">{brl(b.deposit_amount_cents + fee)}</strong>
                        </p>
                      </div>
                      <span
                        className={`admin-badge shrink-0 ${
                          refunded
                            ? 'bg-red-100 text-red-700'
                            : passed
                              ? 'bg-green-100 text-green-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {refunded ? 'Estornado' : passed ? 'Repassado' : 'A repassar'}
                      </span>
                    </div>
                    {!refunded && (
                      <div className="flex items-center gap-3 mt-2.5">
                        {passed ? (
                          <>
                            <span className="text-xs text-stone-500">
                              Repassado em{' '}
                              {b.payout_date
                                ? new Date(b.payout_date).toLocaleDateString('pt-BR')
                                : '—'}
                            </span>
                            <button
                              onClick={() => handleMarkPayout(b.booking_id, false)}
                              disabled={payoutSaving === b.booking_id}
                              className="text-xs font-semibold text-gold-700 disabled:opacity-60"
                            >
                              Desfazer
                            </button>
                          </>
                        ) : (
                          <button
                            onClick={() => handleMarkPayout(b.booking_id, true)}
                            disabled={payoutSaving === b.booking_id}
                            className="admin-btn-primary px-3 py-1.5 text-xs"
                          >
                            {payoutSaving === b.booking_id ? 'Salvando...' : 'Marcar como repassado'}
                          </button>
                        )}
                      </div>
                    )}
                    {refunded && (
                      <p className="text-xs text-stone-500 mt-2">
                        Sinal devolvido ao cliente — fora do total a repassar. O estorno não é
                        automático: registre a devolução aqui no painel.
                      </p>
                    )}
                  </div>
                );
              })}
              {approvedPayments.length === 0 && (
                <p className="text-sm text-stone-500">Nenhum pagamento aprovado neste período.</p>
              )}
            </div>

              </>
            )}
            {nav === 'agendamentos' && agSub === 'todos' && (
              <>
            <h3 className="font-semibold text-stone-900 mt-6 mb-2">Todos os agendamentos do período</h3>
            <div className="admin-card overflow-x-auto mt-2">
              <table className="admin-table min-w-[640px]">
                <thead>
                  <tr>
                    <th>Data e hora</th>
                    <th>Cliente</th>
                    <th>Serviço</th>
                    <th>Profissional</th>
                    <th className="text-right">Sinal</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rangeBookings
                    .filter((b) => agStatus === 'todos' || b.status === agStatus)
                    .map((b) => {
                      const st = STATUS_LABEL[b.status] ?? STATUS_LABEL.pending;
                      return (
                        <tr key={b.booking_id}>
                          <td className="whitespace-nowrap">
                            {formatDateShort(b.booking_date)} • {b.start_time.slice(0, 5)}
                          </td>
                          <td>
                            <span className="font-semibold text-stone-900">{b.customer_name}</span>
                            <span className="block text-xs text-stone-500">{b.customer_phone}</span>
                          </td>
                          <td>
                            {b.service_name}
                            {(b.fee_amount_cents ?? 0) > 0 && (
                              <span className="block text-xs text-stone-500">
                                Taxa de serviço: {brl(b.fee_amount_cents ?? 0)}
                              </span>
                            )}
                          </td>
                          <td>{b.professional_name || '—'}</td>
                          <td className="text-right whitespace-nowrap">
                            {b.deposit_status === 'paid' ? brl(b.deposit_amount_cents) : '—'}
                          </td>
                          <td>
                            <span className={`admin-badge ${st.cls}`}>{st.label}</span>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
            {rangeBookings.filter((b) => agStatus === 'todos' || b.status === agStatus).length === 0 && !rangeLoading && (
              <p className="text-sm text-stone-500 mt-2">Nenhum agendamento neste período.</p>
            )}
              </>
            )}
          </section>
        )}

        {/* RELATÓRIOS FINANCEIRO — tabelas mensais do ano (Balanço / Por serviço /
            Por pagamento / Por classificação). A Conciliação fica na seção acima. */}
        {nav === 'relatorios' && finSub !== 'conciliacao' && (
          <section className="mt-5">
            <SubTabs
              items={[['balanco', 'Balanço'], ['servico', 'Por serviço'], ['pagamento', 'Por pagamento'], ['conciliacao', 'Conciliação'], ['classificacao', 'Por classificação']]}
              value={finSub}
              onChange={(v) => setFinSub(v as typeof finSub)}
            />
            <div className="flex items-center gap-2 mb-3">
              <label className="text-sm font-semibold text-stone-700">Ano</label>
              <select
                value={reportYear}
                onChange={(e) => setReportYear(Number(e.target.value))}
                className="admin-input w-auto py-2"
              >
                {[2025, 2026, 2027].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              {reportLoading && !reportLoaded && <span className="text-sm text-stone-500">Carregando...</span>}
            </div>
            {finSub === 'balanco' && (
              <div className="admin-card overflow-x-auto">
                <table className="admin-table min-w-96">
                  <thead>
                    <tr>
                      <th>Mês</th>
                      <th className="text-right">Entradas</th>
                      <th className="text-right">Saídas</th>
                      <th className="text-right">Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {MONTHS_SHORT.map((label, i) => {
                      const m = `${reportYear}-${String(i + 1).padStart(2, '0')}`;
                      const ins = reportCash
                        .filter((x) => x.kind === 'in' && x.movement_date.slice(0, 7) === m)
                        .reduce((a, x) => a + x.amount_cents, 0);
                      const outs = reportCash
                        .filter((x) => x.kind === 'out' && x.movement_date.slice(0, 7) === m)
                        .reduce((a, x) => a + x.amount_cents, 0);
                      return (
                        <tr key={m} className="border-b border-stone-100">
                          <td className="font-semibold">
                            {label} {reportYear}
                          </td>
                          <td className="text-right text-green-700">{brl(ins)}</td>
                          <td className="text-right text-red-700">{brl(outs)}</td>
                          <td className="text-right font-semibold">{brl(ins - outs)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="text-xs text-stone-400 px-4 py-2">
                  Só movimentações manuais do caixa — os sinais do Mercado Pago aparecem em
                  Conciliação.
                </p>
              </div>
            )}
            {finSub === 'servico' && (
              <div className="admin-card overflow-x-auto">
                <table className="admin-table min-w-[880px]">
                  <thead>
                    <tr>
                      <th>Serviço</th>
                      {MONTHS_SHORT.map((label) => (
                        <th key={label} className="text-right">
                          {label}
                        </th>
                      ))}
                      <th className="text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const names = [
                        ...new Set(
                          reportBookings.filter((b) => b.status === 'completed').map((b) => b.service_name),
                        ),
                      ];
                      if (names.length === 0)
                        return (
                          <tr>
                            <td className="text-stone-500" colSpan={14}>
                              Sem serviços concluídos em {reportYear}.
                            </td>
                          </tr>
                        );
                      return names.map((name) => {
                        const cells = MONTHS_SHORT.map((_, i) => {
                          const m = `${reportYear}-${String(i + 1).padStart(2, '0')}`;
                          return reportBookings
                            .filter(
                              (b) =>
                                b.status === 'completed' &&
                                b.service_name === name &&
                                b.booking_date.slice(0, 7) === m,
                            )
                            .reduce((a, b) => a + priceOf(b), 0);
                        });
                        const total = cells.reduce((a, v) => a + v, 0);
                        return (
                          <tr key={name} className="border-b border-stone-100">
                            <td className="font-semibold">{name}</td>
                            {cells.map((v, i) => (
                              <td key={i} className="text-right">
                                {v ? brl(v) : '—'}
                              </td>
                            ))}
                            <td className="text-right font-semibold">{brl(total)}</td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
                <p className="text-xs text-stone-400 px-4 py-2">
                  Faturamento = preço dos serviços concluídos, por mês do agendamento.
                </p>
              </div>
            )}
            {finSub === 'pagamento' && (
              <div className="admin-card overflow-x-auto">
                <table className="admin-table min-w-[880px]">
                  <thead>
                    <tr>
                      <th>Método</th>
                      {MONTHS_SHORT.map((label) => (
                        <th key={label} className="text-right">
                          {label}
                        </th>
                      ))}
                      <th className="text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(['pix', 'card'] as const).map((method) => {
                      const cells = MONTHS_SHORT.map((_, i) => {
                        const m = `${reportYear}-${String(i + 1).padStart(2, '0')}`;
                        return reportBookings
                          .filter(
                            (b) =>
                              b.deposit_status === 'paid' &&
                              b.payment_method === method &&
                              b.booking_date.slice(0, 7) === m,
                          )
                          .reduce((a, b) => a + b.deposit_amount_cents, 0);
                      });
                      const total = cells.reduce((a, v) => a + v, 0);
                      return (
                        <tr key={method} className="border-b border-stone-100">
                          <td className="font-semibold">{method === 'pix' ? 'Pix' : 'Cartão'}</td>
                          {cells.map((v, i) => (
                            <td key={i} className="text-right">
                              {v ? brl(v) : '—'}
                            </td>
                          ))}
                          <td className="text-right font-semibold">{brl(total)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="text-xs text-stone-400 px-4 py-2">
                  Sinais pagos no Mercado Pago, por mês do agendamento. O restante a receber
                  no estúdio não entra aqui.
                </p>
              </div>
            )}
            {finSub === 'classificacao' && (
              <div className="admin-card overflow-x-auto">
                <table className="admin-table min-w-[880px]">
                  <thead>
                    <tr>
                      <th>Classificação</th>
                      {MONTHS_SHORT.map((label) => (
                        <th key={label} className="text-right">
                          {label}
                        </th>
                      ))}
                      <th className="text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const cats = [
                        ...new Set(reportCash.filter((x) => x.kind === 'out').map((x) => x.category)),
                      ];
                      if (cats.length === 0)
                        return (
                          <tr>
                            <td className="text-stone-500" colSpan={14}>
                              Sem saídas em {reportYear}.
                            </td>
                          </tr>
                        );
                      return cats.map((cat) => {
                        const cells = MONTHS_SHORT.map((_, i) => {
                          const m = `${reportYear}-${String(i + 1).padStart(2, '0')}`;
                          return reportCash
                            .filter(
                              (x) => x.kind === 'out' && x.category === cat && x.movement_date.slice(0, 7) === m,
                            )
                            .reduce((a, x) => a + x.amount_cents, 0);
                        });
                        const total = cells.reduce((a, v) => a + v, 0);
                        return (
                          <tr key={cat} className="border-b border-stone-100">
                            <td className="font-semibold">{cat}</td>
                            {cells.map((v, i) => (
                              <td key={i} className="text-right">
                                {v ? brl(v) : '—'}
                              </td>
                            ))}
                            <td className="text-right font-semibold">{brl(total)}</td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
                <p className="text-xs text-stone-400 px-4 py-2">
                  Saídas do caixa por classificação e mês.
                </p>
              </div>
            )}
          </section>
        )}

        {/* AUTOMAÇÃO DE WHATSAPP — EM BREVE */}
        {nav === 'whatsapp' && (
          <section className="mt-5">
            <h2 className="font-semibold text-stone-900">Conexão WhatsApp</h2>
            <p className="text-sm text-stone-500 mt-1">
              Status: envio manual — os lembretes são enviados por você, um toque abre o
              WhatsApp com a mensagem pronta. O envio automático ainda não está ligado.
            </p>
            <div className="admin-card p-5 mt-3">
              <p className="font-display text-lg font-semibold text-gold-700">Em breve — envio automático</p>
              <p className="text-sm text-stone-600 mt-2">
                Os lembretes vão passar a ser enviados sozinhos pelo WhatsApp da profissional.
                Por enquanto, os lembretes continuam manuais no Calendário — um toque abre
                o WhatsApp com a mensagem pronta.
              </p>
            </div>

            <h3 className="font-semibold text-stone-900 mt-6 mb-2">O que será automatizado</h3>
            <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0">
              {PLANNED_AUTOMATIONS.map((a) => (
                <div key={a.id} className="admin-card p-4">
                  <p className="font-semibold text-stone-900">
                    {a.label}{' '}
                    <span className={`admin-badge ${a.status === 'manual' ? 'bg-green-100 text-green-800' : 'bg-stone-200 text-stone-600'}`}>
                      {a.status === 'manual' ? 'já existe manual' : 'planejado'}
                    </span>
                  </p>
                  <p className="text-sm text-stone-500">{a.trigger}</p>
                  <p className="text-sm text-stone-600 bg-gold-50 rounded-xl p-3 mt-2">
                    {fillReminderTemplate(a.template, {
                      nome: 'Maria', servico: 'Volume Brasileiro', data: '09/12/2026', hora: '14:00',
                    })}
                  </p>
                </div>
              ))}
            </div>

            <h3 className="font-semibold text-stone-900 mt-6 mb-2">O que falta para ligar</h3>
            <div className="space-y-2">
              {AUTOMATION_PREREQUISITES.map((p) => (
                <div key={p.label} className="admin-card px-4 py-2.5 text-sm flex items-start gap-2">
                  <span className={`mt-0.5 inline-block w-5 h-5 rounded-full text-center text-xs leading-5 font-bold shrink-0 ${p.done ? 'bg-green-600 text-white' : 'bg-stone-200 text-stone-600'}`}>
                    {p.done ? '✓' : '•'}
                  </span>
                  <span>
                    <span className="font-semibold text-stone-900">{p.label}</span>
                    <span className="block text-stone-500">{p.detail}</span>
                  </span>
                </div>
              ))}
            </div>
            <p className="text-xs text-stone-400 mt-3">
              Os textos acima são os mesmos dos lembretes manuais (src/config/reminders.ts).
              Quando a automação for ligada, eles serão enviados como modelos aprovados pela Meta.
            </p>
          </section>
        )}

        {nav === 'configuracoes' && cfgSub === 'pagamentos' && (
          <section className="mt-5">
            <SubTabs
              items={[['geral', 'Geral'], ['cadastrais', 'Dados Cadastrais'], ['pagamentos', 'Pagamentos Online'], ['templates', 'Template de Mensagens'], ['historico', 'Histórico de atividades']]}
              value={cfgSub}
              onChange={(v) => setCfgSub(v as typeof cfgSub)}
            />
            <h2 className="font-semibold text-stone-900">Pagamentos — conta Mercado Pago de cada profissional</h2>
            <p className="text-sm text-stone-500 mt-1">
              Com a conta conectada, o sinal dos agendamentos daquela profissional cai
              direto na conta Mercado Pago dela e a taxa de serviço (quando houver) volta
              para a conta do administrador. Enquanto ela não conectar, os pagamentos
              dela continuam no fluxo antigo (conta do administrador) e o repasse é
              feito à mão em Relatórios › Conciliação.
            </p>

            {mpStatus?.tableMissing && (
              <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-xl px-4 py-3 mt-4">
                A tabela de conexão ainda não foi criada no banco. Aplique o SQL de
                db/migrations/2026-12-07-mp-seller.sql antes de conectar.
              </div>
            )}

            <div className="space-y-3 mt-4">
              {(mpStatus?.connections ?? []).map((c) => (
                <div
                  key={c.professional_id}
                  className={`admin-card p-5 ${c.connected ? 'border-green-200' : 'border-amber-200'}`}
                >
                  <p className="font-semibold text-stone-900">
                    {c.professional_name}
                    {c.professional_title && (
                      <span className="font-normal text-sm text-stone-500"> — {c.professional_title}</span>
                    )}
                  </p>
                  {c.connected ? (
                    <>
                      <p className="flex items-center gap-2 font-semibold text-green-800 mt-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-green-500 inline-block" />
                        Conectado
                      </p>
                      <p className="text-sm text-stone-600 mt-2">
                        Conta: <strong className="text-ink">{c.sellerNickname || c.sellerId || '—'}</strong>
                        {c.expiresAt && (
                          <>
                            <br />
                            Token válido até{' '}
                            {new Date(c.expiresAt).toLocaleString('pt-BR')}
                          </>
                        )}
                      </p>
                      {c.expiringSoon && (
                        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mt-3">
                          O token expira em menos de 24 horas. A renovação é automática, mas se
                          falhar, reconecte abaixo.
                        </p>
                      )}
                      <a
                        href={`/api/mp/oauth-start?professional_id=${c.professional_id}`}
                        className="inline-block mt-4 admin-btn-primary"
                      >
                        Reconectar Mercado Pago
                      </a>
                    </>
                  ) : (
                    <>
                      <p className="flex items-center gap-2 font-semibold text-amber-800 mt-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
                        Não conectado
                      </p>
                      <p className="text-sm text-stone-600 mt-2">
                        Os pagamentos dela estão caindo na conta do administrador (fluxo antigo).
                        Conecte a conta Mercado Pago dela para o sinal cair direto nela.
                      </p>
                      {!mpStatus?.hasAdminToken && (
                        <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2 mt-3">
                          Atenção: nem o fluxo antigo está configurado (falta
                          RAFINHA_MERCADOPAGO_ACCESS_TOKEN). Sem ele e sem a conexão, os
                          pagamentos não funcionam.
                        </p>
                      )}
                      <a
                        href={`/api/mp/oauth-start?professional_id=${c.professional_id}`}
                        className="inline-block mt-4 admin-btn-primary"
                      >
                        Conectar Mercado Pago
                      </a>
                    </>
                  )}
                </div>
              ))}
              {(mpStatus?.connections ?? []).length === 0 && !mpStatus?.tableMissing && (
                <p className="text-sm text-stone-500">Nenhuma profissional cadastrada.</p>
              )}
            </div>
            <p className="text-xs text-stone-400 mt-4">
              A conexão usa o login do Mercado Pago da própria profissional (OAuth) — ela
              autoriza com a conta dela. Nenhum token fica no navegador: eles são guardados
              só no servidor. Cada profissional precisa configurar o parcelamento na conta
              dela ("Parcelado comprador") antes de receber no cartão. Reembolso e
              cancelamento não são automáticos — o estado é registrado aqui no painel.
            </p>
          </section>
        )}

        {/* PAINEL */}
        {nav === 'painel' && (
          <section className="mt-5">
            <p className="text-xs text-stone-500 mb-3">
              Período: {rangeFrom && rangeTo ? `${brDate(rangeFrom)} a ${brDate(rangeTo)}` : '—'} (mês
              atual) • comparação com o mês anterior.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-4">
              {(() => {
                const prevCompleted = painelPrev.filter((b) => b.status === 'completed');
                const prevFat = prevCompleted.reduce((s, b) => s + priceOf(b), 0);
                const prevTicket = prevCompleted.length ? Math.round(prevFat / prevCompleted.length) : 0;
                const cards = [
                  { label: 'Faturamento', value: brl(faturamentoCents), prev: brl(prevFat), pct: pctOf(faturamentoCents, prevFat), wide: true },
                  { label: 'Atendimentos', value: String(rangeBookings.length), prev: String(painelPrev.length), pct: pctOf(rangeBookings.length, painelPrev.length), wide: false },
                  { label: 'Ticket médio', value: brl(ticketMedioCents), prev: brl(prevTicket), pct: pctOf(ticketMedioCents, prevTicket), wide: false },
                  { label: 'Sinais recebidos', value: brl(sinaisRecebidosCents), prev: '—', pct: null, wide: false },
                ];
                return cards.map((c) => (
                  <div key={c.label} className={`admin-card p-4 ${c.wide ? 'col-span-2' : ''}`}>
                    <p className="text-xs text-stone-500">{c.label}</p>
                    <p className="flex items-baseline gap-2">
                      {rangeLoading ? (
                        <span className="font-display font-semibold text-lg leading-tight text-stone-400">Carregando…</span>
                      ) : (
                        <span className="font-display font-semibold text-[28px] leading-tight text-gold-600">{c.value}</span>
                      )}
                      {!rangeLoading && !painelPrevLoading && c.pct !== null && (
                        <span className={`text-xs font-bold ${c.pct >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                          {c.pct >= 0 ? `+${c.pct}%` : `${c.pct}%`}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-stone-400">mês anterior: {painelPrevLoading ? '…' : c.prev}</p>
                    {c.wide && (
                      <button onClick={() => goNav('relatorios')} className="text-xs font-semibold text-gold-700 mt-1">
                        Ver balanço →
                      </button>
                    )}
                  </div>
                ));
              })()}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
              <div className="admin-card p-4">
                <p className="text-xs text-stone-500">Novos clientes no período</p>
                {!clientsLoaded ? (
                  <p className="font-display font-semibold text-lg leading-tight text-stone-400">Carregando…</p>
                ) : (
                  <p className="font-display font-semibold text-[28px] leading-tight text-gold-600">
                    {
                      registeredClients.filter(
                        (c) =>
                          rangeFrom &&
                          rangeTo &&
                          c.created_at.slice(0, 10) >= rangeFrom &&
                          c.created_at.slice(0, 10) <= rangeTo,
                      ).length
                    }
                  </p>
                )}
                <p className="text-xs text-stone-400">total cadastradas: {clientsLoaded ? registeredClients.length : '…'}</p>
              </div>
              <div className="admin-card p-4">
                <p className="text-xs text-stone-500">A receber no estúdio</p>
                {rangeLoading ? (
                  <p className="font-display font-semibold text-lg leading-tight text-stone-400">Carregando…</p>
                ) : (
                  <p className="font-display font-semibold text-[28px] leading-tight text-gold-600">{brl(aReceberCents)}</p>
                )}
                <p className="text-xs text-stone-400">
                  {rangeLoading ? (
                    '…'
                  ) : (
                    <>
                      {countByStatus('completed')} concluído(s) • {countByStatus('cancelled')} cancelado(s) •{' '}
                      {countByStatus('no_show')} não compareceu(ram)
                    </>
                  )}
                </p>
              </div>
            </div>
            <h3 className="font-semibold text-stone-900 mt-6 mb-2">Faturamento por dia</h3>
            {rangeLoading ? (
              <p className="text-sm text-stone-500">Carregando…</p>
            ) : chartData.length === 0 ? (
              <p className="text-sm text-stone-500">Sem serviços concluídos neste período.</p>
            ) : (
              <div className="admin-card p-4">
                <svg viewBox="0 0 600 190" className="w-full" role="img" aria-label="Gráfico de faturamento por dia">
                  {[0.25, 0.5, 0.75].map((f) => (
                    <line key={f} x1="10" y1={150 - 130 * f} x2="590" y2={150 - 130 * f} stroke="#E7E9EF" strokeWidth="1" strokeDasharray="2 4" />
                  ))}
                  <line x1="10" y1="150" x2="590" y2="150" stroke="#E7E9EF" strokeWidth="1" />
                  <polyline
                    fill="none"
                    stroke="#B8923A"
                    strokeWidth="2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={chartData
                      .map((d, i) => {
                        const x = chartData.length > 1 ? 20 + (i * 560) / (chartData.length - 1) : 300;
                        const y = 150 - (chartMax > 0 ? (d.value / chartMax) * 130 : 0);
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                  {chartData.map((d, i) => {
                    const x = chartData.length > 1 ? 20 + (i * 560) / (chartData.length - 1) : 300;
                    const y = 150 - (chartMax > 0 ? (d.value / chartMax) * 130 : 0);
                    return (
                      <g key={d.key}>
                        <circle cx={x} cy={y} r="4" fill="#fff" stroke="#B8923A" strokeWidth="2" />
                        <text x={x} y={168} textAnchor="middle" fontSize="10" fill="#78716c">
                          {d.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
                <p className="text-xs text-stone-500 text-center">
                  {chartData.length > 1
                    ? `Total no período: ${brl(faturamentoCents)}`
                    : `Total em ${brDate(rangeFrom)}: ${brl(faturamentoCents)}`}
                </p>
              </div>
            )}
            <h3 className="font-semibold text-stone-900 mt-6 mb-2">Próximos atendimentos — hoje</h3>
            <div className="space-y-2">
              {loadingDay ? (
                <p className="text-sm text-stone-500">Carregando…</p>
              ) : (
                <>
                  {dayBookings
                    .filter((b) => b.status === 'pending' || b.status === 'confirmed')
                    .map((b, idx) => (
                  <div
                    key={b.booking_id}
                    className={`admin-card px-4 py-3 text-sm flex items-center gap-3 ${
                      idx === 0 ? 'border-r-4 border-r-green-500' : ''
                    }`}
                  >
                    <span className="w-10 h-10 shrink-0 rounded-full bg-gold-100 text-gold-800 text-sm font-bold flex items-center justify-center">
                      {initialsOf(b.customer_name)}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[11px] font-bold text-red-600">hoje</span>
                      <span className="block font-bold uppercase text-stone-900 truncate">{b.service_name}</span>
                      <span className="block text-xs text-stone-500">
                        {b.customer_name}
                        {b.professional_name ? ` com ${b.professional_name}` : ''} •{' '}
                        <span className="font-semibold text-gold-700">
                          {b.start_time.slice(0, 5)} – {b.end_time.slice(0, 5)}
                        </span>
                      </span>
                    </span>
                    <span className="text-right shrink-0">
                      <span className="block text-stone-400 text-lg leading-none">→</span>
                      <span className="block text-[11px] text-stone-500 mt-1">
                        {STATUS_LABEL[b.status]?.label ?? b.status}
                      </span>
                    </span>
                  </div>
                ))}
              {dayBookings.filter((b) => b.status === 'pending' || b.status === 'confirmed').length === 0 && (
                <p className="text-sm text-stone-500">Nenhum atendimento restante hoje.</p>
              )}
                </>
              )}
            </div>
            <button onClick={() => goNav('calendario')} className="mt-3 text-sm font-semibold text-gold-700">
              Ver mais no Calendário →
            </button>
          </section>
        )}

        {/* RECOMENDAÇÕES */}
        {nav === 'recomendacoes' && (
          <section className="mt-5">
            {(() => {
              const items = [
                { id: 'servicos', label: 'Cadastre seus serviços com preço e duração', done: services.length > 0 },
                { id: 'profissionais', label: 'Cadastre a profissional do estúdio', done: professionals.length > 0 },
                { id: 'horarios', label: 'Confira os dias e horários de atendimento', done: hours.some((h) => h.is_open) },
                { id: 'localizacao', label: 'Preencha o endereço do estúdio', done: professionals.some((p) => !!p.address) },
                {
                  id: 'mp',
                  label: 'Conecte a conta Mercado Pago da profissional',
                  done: (mpStatus?.connections ?? []).some((c) => c.connected),
                },
                { id: 'anamnese', label: 'Crie um modelo de anamnese', done: anamneseTemplates.length > 0 },
                { id: 'agendamento', label: 'Receba o primeiro agendamento pelo site', done: rangeBookings.length > 0 },
                { id: 'clientes', label: 'Importe ou cadastre suas clientes', done: registeredClients.length > 0 },
              ];
              const active = items.filter((i) => !dismissedTips.includes(i.id));
              const done = active.filter((i) => i.done).length;
              const pct = active.length ? Math.round((done / active.length) * 100) : 100;
              return (
                <>
                  <div className="admin-card p-4 mb-4">
                    <p className="font-semibold text-stone-900">
                      {done} de {active.length} concluídas — {pct}%
                    </p>
                    <div className="h-2 bg-stone-200 rounded-full mt-2 overflow-hidden">
                      <div className="h-full bg-brand-600 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <div className="space-y-2">
                    {active.map((i) => (
                      <div
                        key={i.id}
                        className="admin-card px-4 py-3 text-sm flex items-start justify-between gap-3"
                      >
                        <span className="flex items-start gap-2">
                          <span
                            className={`mt-0.5 inline-block w-5 h-5 rounded-full text-center text-xs leading-5 font-bold shrink-0 ${
                              i.done ? 'bg-green-600 text-white' : 'bg-stone-200 text-stone-600'
                            }`}
                          >
                            {i.done ? '✓' : '•'}
                          </span>
                          <span className={i.done ? 'text-stone-400 line-through' : 'text-stone-800'}>{i.label}</span>
                        </span>
                        <button
                          onClick={() => setDismissedTips((d) => [...d, i.id])}
                          className="text-xs font-semibold text-stone-400 shrink-0"
                        >
                          Dispensar
                        </button>
                      </div>
                    ))}
                    {active.length === 0 && (
                      <p className="text-sm text-stone-500">Tudo dispensado — a agenda está pronta.</p>
                    )}
                  </div>
                  {dismissedTips.length > 0 && (
                    <button
                      onClick={() => setDismissedTips([])}
                      className="mt-3 text-sm font-semibold text-gold-700"
                    >
                      Mostrar dispensadas ({dismissedTips.length})
                    </button>
                  )}
                </>
              );
            })()}
          </section>
        )}

        {/* INDIQUE E GANHE */}
        {nav === 'indique' && (
          <section className="mt-5">
            <div className="admin-card p-5">
              <p className="font-display text-lg font-semibold text-gold-700">Indique e ganhe R$ 20 por indicação</p>
              <p className="text-sm text-stone-600 mt-2">
                Quando uma profissional indicada por você pagar a primeira mensalidade (R$ 50),
                você recebe R$ 20 no Pix. A indicação vale uma vez por profissional indicada.
              </p>
            </div>
            <h3 className="font-semibold text-stone-900 mt-6 mb-2">Como funciona</h3>
            <ol className="space-y-2 list-none">
              {[
                'Você indica uma profissional para a plataforma.',
                'Ela cria a agenda dela e começa o teste grátis de 7 dias.',
                'Ela paga a primeira mensalidade de R$ 50.',
                'Você recebe R$ 20 no Pix.',
              ].map((s, i) => (
                <li key={i} className="admin-card px-4 py-3 text-sm">
                  <span className="font-semibold text-stone-900">{i + 1}. </span>
                  {s}
                </li>
              ))}
            </ol>
            <p className="text-xs text-stone-500 mt-4">
              O acompanhamento de indicações ainda não está no painel — as indicações são
              registradas direto com o administrador por enquanto.
            </p>
          </section>
        )}

        {/* AJUDA */}
        {nav === 'ajuda' && (
          <section className="mt-5">
            <div className="admin-card p-4 mb-4">
              <p className="font-semibold text-stone-900">Central de ajuda</p>
              <p className="text-sm text-stone-600 mt-1">
                Dúvidas frequentes sobre a agenda. Se não achar aqui, fale com o suporte no
                WhatsApp pelo menu "Outros".
              </p>
            </div>
            {(
              [
                [
                  'Primeiros passos',
                  [
                    ['Como a cliente agenda?', 'Ela abre o link da página de agendamento, escolhe o serviço, a profissional, a data e a hora, e paga o sinal por Pix ou cartão.'],
                    ['Como recebo o sinal?', 'O sinal cai na conta Mercado Pago da profissional (quando conectada) ou na conta do administrador, e o repasse é marcado em Relatórios › Conciliação.'],
                  ],
                ],
                [
                  'Cadastros',
                  [
                    ['Como cadastro um serviço?', 'Em Serviços, toque em "+ Adicionar serviço" e preencha nome, preço, duração e o sinal.'],
                    ['Como bloqueio uma cliente?', 'Em Clientes › Lista, no fim da página, preencha o nome, o WhatsApp e o motivo e toque em "Bloquear cliente".'],
                  ],
                ],
                [
                  'Agendamentos',
                  [
                    ['Como crio um agendamento manual?', 'Toque em "+ Novo agendamento" no topo — ele já nasce confirmado, com o sinal recebido direto no estúdio.'],
                    ['Como remarco ou cancelo?', 'No Calendário, abra o dia e use os botões do agendamento. Cancelar com menos de 24h perde o sinal, conforme a política.'],
                  ],
                ],
                [
                  'Financeiro',
                  [
                    ['Onde vejo entradas e saídas?', 'Em Entradas de Caixa e Saídas de Caixa, com filtro por período. O resumo do ano fica em Relatórios Financeiro.'],
                    ['Como marco uma comissão como paga?', 'Em Profissionais › Comissões, toque em "Marcar como paga" na comissão.'],
                  ],
                ],
                [
                  'Configurações',
                  [
                    ['Onde conecto o Mercado Pago?', 'Em Configurações › Pagamentos Online. Cada profissional conecta a própria conta.'],
                    ['Onde vejo a política da empresa?', 'Em Política da Empresa — o texto é o mesmo que a cliente aceita ao agendar.'],
                  ],
                ],
              ] as [string, [string, string][]][]
            ).map(([group, articles]) => (
              <div key={group} className="mb-5">
                <h3 className="font-semibold text-stone-900 mb-2">{group}</h3>
                <div className="space-y-2">
                  {articles.map(([q, a]) => (
                    <div key={q} className="admin-card px-4 py-3">
                      <p className="text-sm font-semibold text-stone-900">{q}</p>
                      <p className="text-sm text-stone-600 mt-1">{a}</p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <a
              href={SUPPORT_WHATSAPP_URL}
              target="_blank"
              rel="noreferrer"
              className="block text-center admin-btn-primary"
            >
              Falar com o suporte no WhatsApp
            </a>
          </section>
        )}

        {/* CONFIGURAÇÕES */}
        {nav === 'configuracoes' && cfgSub !== 'pagamentos' && (
          <section className="mt-5">
            <SubTabs
              items={[['geral', 'Geral'], ['cadastrais', 'Dados Cadastrais'], ['pagamentos', 'Pagamentos Online'], ['templates', 'Template de Mensagens'], ['historico', 'Histórico de atividades']]}
              value={cfgSub}
              onChange={(v) => setCfgSub(v as typeof cfgSub)}
            />
            {cfgSub === 'geral' && (
              <div className="space-y-3">
                <div className="admin-card p-4">
                  <h3 className="font-semibold text-stone-900 mb-2">Restrições</h3>
                  <p className="text-sm text-stone-600">Primeiro agendamento possível: com 2 horas de antecedência.</p>
                  <p className="text-sm text-stone-600">Cancelamento pela cliente: até 4 horas antes do horário.</p>
                  <p className="text-sm text-stone-600">Máximo de agendamentos futuros por cliente: 3.</p>
                  <p className="text-xs text-stone-400 mt-2">
                    Essas regras são fixas da plataforma por enquanto — a edição delas vem na
                    próxima versão.
                  </p>
                </div>
                <div className="admin-card p-4">
                  <h3 className="font-semibold text-stone-900 mb-2">Aparência</h3>
                  <p className="text-sm text-stone-600">Cor da marca: dourado.</p>
                  <p className="text-xs text-stone-400 mt-2">A cor é definida na identidade do estúdio.</p>
                </div>
                <div className="admin-card p-4">
                  <h3 className="font-semibold text-stone-900 mb-2">Configurações do cliente</h3>
                  <p className="text-sm text-stone-600">A cliente agenda sozinha pelo site, sem senha.</p>
                  <p className="text-sm text-stone-600">O CPF é pedido no agendamento e fica no cadastro.</p>
                  <p className="text-sm text-stone-600">
                    Lembretes de WhatsApp: manuais (um toque abre a mensagem pronta) — o envio
                    automático ainda não está ligado.
                  </p>
                </div>
              </div>
            )}
            {cfgSub === 'cadastrais' && (
              <div className="admin-card p-4">
                <h3 className="font-semibold text-stone-900 mb-2">Dados cadastrais</h3>
                {professionals.length === 0 ? (
                  <p className="text-sm text-stone-500">Nenhuma profissional cadastrada.</p>
                ) : (
                  professionals.map((p) => (
                    <div
                      key={p.id}
                      className="text-sm text-stone-600 space-y-1 border-b border-stone-100 py-3 last:border-0"
                    >
                      <p>
                        <span className="font-semibold text-stone-900">{p.name}</span>
                        {p.title ? ` — ${p.title}` : ''}
                      </p>
                      {p.whatsapp && <p>WhatsApp: {maskPhone(p.whatsapp)}</p>}
                      {p.address && <p>Endereço: {p.address}</p>}
                    </div>
                  ))
                )}
                <p className="text-xs text-stone-400 mt-3">Para alterar, edite a profissional em Profissionais.</p>
              </div>
            )}
            {cfgSub === 'templates' && (
              <div className="space-y-3">
                <p className="text-xs text-stone-500">
                  Os modelos são manuais: um toque no Calendário abre o WhatsApp com a mensagem
                  pronta. Quando a automação for ligada, eles serão enviados como modelos
                  aprovados pela Meta.
                </p>
                {(
                  [
                    ['confirmacao', 'Novo agendamento'],
                    ['amanha', 'Lembrete 1 dia antes'],
                    ['hoje', 'Lembrete do dia'],
                    ['aniversario', 'Aniversário'],
                    ['cancelamento', 'Cancelamento'],
                    ['recuperacao', 'Recuperação de cliente'],
                  ] as [ReminderKind, string][]
                ).map(([kind, label]) => (
                  <div key={kind} className="admin-card p-4">
                    <p className="font-semibold text-stone-900 text-sm">{label}</p>
                    <p className="text-sm text-stone-600 bg-gold-50 rounded-xl p-3 mt-2">{REMINDER_TEMPLATES[kind]}</p>
                  </div>
                ))}
                <div className="admin-card p-4">
                  <p className="font-semibold text-stone-900 text-sm mb-2">Variáveis disponíveis</p>
                  <p className="text-xs text-stone-600">
                    {'{nome}'} — nome da cliente · {'{servico}'} — serviço · {'{data}'} — data ·{' '}
                    {'{hora}'} — hora · {'{endereco}'} — endereço do estúdio
                  </p>
                </div>
              </div>
            )}
            {cfgSub === 'historico' && (
              <div className="admin-card p-5 text-center">
                <p className="font-semibold text-stone-900">Histórico de atividades</p>
                <p className="text-sm text-stone-500 mt-2">
                  Ainda não há registro de atividades — não existe endpoint de auditoria no
                  servidor. O histórico (novo agendamento, edição, cancelamento, cadastro)
                  entra na próxima versão.
                </p>
              </div>
            )}
          </section>
        )}

        {/* POLÍTICA DA EMPRESA */}
        {nav === 'politica' && (
          <section className="mt-5">
            <div className="admin-card p-4">
              <p className="text-sm text-stone-600 mb-3">
                Este é o texto que a cliente lê e aceita ao agendar (versão {POLICY_VERSION}).
                A edição é feita na configuração do site por enquanto — fale com o administrador
                para alterar.
              </p>
              <textarea
                value={POLICY_TEXT}
                readOnly
                rows={16}
                className="admin-input bg-stone-50 text-stone-700"
              />
            </div>
          </section>
        )}

        {/* LOCALIZAÇÕES */}
        {nav === 'localizacoes' && (
          <section className="mt-5">
            {locationPageOpen ? (
              <div>
                <div className="flex items-center gap-3 mb-4">
                  <button
                    onClick={() => setLocationPageOpen(false)}
                    className="text-sm font-semibold text-gold-700"
                  >
                    ‹ Voltar
                  </button>
                  <h2 className="font-semibold text-stone-900 text-lg">
                    Editar local — {locationProfessionalName}
                  </h2>
                </div>
                <form onSubmit={submitLocationPage}>
                  {!locationAvailable && (
                    <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-3">
                      Para salvar o endereço, aplique o SQL de
                      db/migrations/2026-12-08-localizacao-profissional.sql no banco primeiro — os
                      campos abaixo estão travados até lá. O site continua mostrando o endereço
                      atual enquanto isso.
                    </p>
                  )}
                  <label className="block mb-3">
                    <span className="text-sm text-stone-700">Endereço</span>
                    <input
                      value={locationForm.address}
                      onChange={(e) => setLocationForm({ ...locationForm, address: e.target.value })}
                      placeholder="Ex.: Rua, número — bairro, cidade (UF)"
                      disabled={!locationAvailable}
                      className="mt-1 admin-input disabled:bg-stone-100 disabled:text-stone-400"
                    />
                    <span className="text-xs text-stone-500">
                      É este endereço que aparece no site (entrada e rodapé) e nos lembretes de WhatsApp.
                    </span>
                  </label>
                  <label className="block mb-3">
                    <span className="text-sm text-stone-700">Link do Google Maps</span>
                    <input
                      value={locationForm.maps_url}
                      onChange={(e) => setLocationForm({ ...locationForm, maps_url: e.target.value })}
                      placeholder="Cole o link do Google Maps do estúdio"
                      inputMode="url"
                      disabled={!locationAvailable}
                      className="mt-1 admin-input disabled:bg-stone-100 disabled:text-stone-400"
                    />
                    <span className="text-xs text-stone-500">
                      É para onde vai o botão "Localização" do site. Sem ele, o botão não aparece.
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      captureLocationInto(
                        (patch) => setLocationForm((f) => mergeLocationPatch(f, patch)),
                        setLocationPageMessage,
                      )
                    }
                    disabled={!locationAvailable || locating}
                    className="w-full rounded-full border border-gold-500 text-gold-700 font-semibold py-2.5 text-sm disabled:opacity-50"
                  >
                    {locating ? 'Buscando sua localização…' : '📍 Usar minha localização atual'}
                  </button>
                  <span className="text-xs text-stone-500 block mt-1 mb-3">
                    Estando no estúdio, toque para capturar o ponto exato: o celular pede permissão, monta o link
                    do Maps e sugere o endereço. Confira o endereço sugerido antes de salvar.
                  </span>
                  {locationPageMessage && (
                    <p className="text-xs text-stone-600 bg-stone-100 rounded-xl px-3 py-2 mb-3">{locationPageMessage}</p>
                  )}
                  {(locationForm.latitude || locationForm.longitude) && (
                    <p className="text-xs text-stone-500 mb-3">
                      Ponto salvo: {locationForm.latitude || '—'}, {locationForm.longitude || '—'}
                    </p>
                  )}
                  <div className="sticky bottom-0 bg-white py-3 mt-4 flex gap-2 border-t border-stone-200">
                    <button
                      type="submit"
                      disabled={!locationAvailable}
                      className="flex-1 admin-btn-primary"
                    >
                      Salvar
                    </button>
                    <button
                      type="button"
                      onClick={() => setLocationPageOpen(false)}
                      className="flex-1 admin-btn-secondary"
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              </div>
            ) : (
              <>
                <div className="admin-card p-4">
                  <p className="font-semibold text-stone-900">Matriz</p>
                  <p className="text-sm text-stone-500 mt-1">
                    {professionals.find((p) => p.address)?.address ||
                      'Preencha o campo Endereço para que a localização apareça no mapa.'}
                  </p>
                  <p className="text-xs text-stone-400 mt-1">{professionals.map((p) => p.name).join(', ')}</p>
                  <button
                    onClick={() => openLocationPage()}
                    className="mt-3 admin-btn-primary"
                  >
                    Editar Local
                  </button>
                </div>
                <button
                  onClick={() => openLocationPage()}
                  className="mt-3 w-full min-h-24 rounded-2xl border-2 border-dashed border-stone-300 text-stone-500 font-semibold text-sm hover:border-gold-500 hover:text-gold-700"
                >
                  + Adicionar Localização
                </button>
                <p className="text-xs text-stone-500 mt-3">
                  Por enquanto só há um local (Matriz). Vários locais precisam de uma tabela
                  nova no banco.
                </p>
              </>
            )}
          </section>
        )}
      </main>
      </div>

        {/* DRAWER "+ NOVO AGENDAMENTO" (topo) */}

        {/* Barra inferior mobile — padrão Agenda Fácil: Hoje · Agenda · + · Clientes · Mais */}
        <nav aria-label="Navegação principal" className="admin-bottom-nav fixed bottom-0 inset-x-0 z-40 lg:hidden bg-white/95 backdrop-blur border-t border-stone-200 pb-[env(safe-area-inset-bottom)]">
          <div className="grid grid-cols-5 h-16 max-w-md mx-auto">
            {([['calendario', 'Hoje'], ['agendamentos', 'Agenda']] as [NavId, string][]).map(([key, label]) => (
              <button key={key} onClick={() => goNav(key)} className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${nav === key ? 'text-stone-900' : 'text-stone-400'}`}>
                <span className={nav === key ? 'bg-stone-100 rounded-full px-3 py-0.5' : 'px-3 py-0.5'}><NavIcon name={key} /></span>
                {label}
                {key === 'calendario' && pendingReminders > 0 && (
                  <span className="absolute top-1 right-1/2 translate-x-5 inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full bg-red-600 text-white text-[11px] font-bold">{pendingReminders}</span>
                )}
              </button>
            ))}
            <div className="flex items-start justify-center">
              <button onClick={openDrawer} aria-label="Novo agendamento" className="-mt-4 w-12 h-12 rounded-full bg-stone-900 text-white text-2xl font-semibold shadow-lg flex items-center justify-center">+</button>
            </div>
            <button onClick={() => goNav('clientes')} className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${nav === 'clientes' ? 'text-stone-900' : 'text-stone-400'}`}>
              <span className={nav === 'clientes' ? 'bg-stone-100 rounded-full px-3 py-0.5' : 'px-3 py-0.5'}><NavIcon name="clientes" /></span>
              Clientes
            </button>
            <button onClick={() => setMenuOpen(true)} className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-stone-400">
              <span className="px-3 py-0.5 text-base leading-none">☰</span>
              Mais
            </button>
          </div>
        </nav>
        {drawerOpen && (
          <>
            <button
              aria-hidden
              tabIndex={-1}
              onClick={() => setDrawerOpen(false)}
              className="fixed inset-0 z-40 bg-black/40"
            />
            <aside className="fixed right-0 top-0 z-50 h-full w-full max-w-[520px] bg-white shadow-xl overflow-y-auto">
              <div className="sticky top-0 z-10 bg-white border-b border-stone-200 px-4 py-3 flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-stone-900 text-lg">Novo agendamento</h2>
                  <p className="text-xs text-stone-500">Crie um agendamento confirmado para a cliente.</p>
                </div>
                <button
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Fechar"
                  className="w-9 h-9 shrink-0 rounded-lg bg-white border border-stone-300 font-bold"
                >
                  ✕
                </button>
              </div>
              <form onSubmit={submitNewBooking} className="p-4">
                <p className="text-xs text-stone-500 mb-4">
                  O agendamento já nasce confirmado — o sinal é recebido direto pela profissional
                  (Pix ou cartão) e marcado como pago.
                </p>
                <p className="admin-group-title">1. Serviço e horário</p>
                <label className="block mb-3">
                  <span className="admin-label">Serviço *</span>
                  <select
                    value={nbServiceId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setNbServiceId(id);
                      const svc = services.find((s) => s.id === id);
                      if (svc) {
                        setNbProfessionalId(svc.professional_id);
                        setNbTime('');
                        loadNbSlots(id, nbDate, svc.professional_id);
                      }
                    }}
                    className="mt-1 admin-input"
                  >
                    {services.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} — {brl(s.price_cents)}
                      </option>
                    ))}
                  </select>
                </label>
                {(() => {
                  const svc = services.find((s) => s.id === nbServiceId);
                  if (!svc) return null;
                  return (
                    <div className="flex items-center gap-3 admin-card px-3 py-2 mb-3">
                      {svc.photo_url ? (
                        <img src={svc.photo_url} alt="" className="w-10 h-10 rounded-lg object-cover" />
                      ) : (
                        <span className="w-10 h-10 shrink-0 rounded-lg bg-gold-100 text-gold-800 font-bold flex items-center justify-center">
                          {initialsOf(svc.name)}
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-stone-900 truncate">{svc.name}</span>
                        <span className="block text-xs text-stone-500">
                          {formatDuration(svc.duration_minutes)} • {brl(svc.price_cents)}
                        </span>
                      </span>
                    </div>
                  );
                })()}
                <label className="block mb-3">
                  <span className="admin-label">Profissional</span>
                  <select
                    value={nbProfessionalId}
                    onChange={(e) => {
                      setNbProfessionalId(e.target.value);
                      setNbTime('');
                      loadNbSlots(nbServiceId, nbDate, e.target.value);
                    }}
                    className="mt-1 admin-input"
                  >
                    <option value="">A do serviço</option>
                    {professionals
                      .filter((p) => p.active)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                </label>
                {(() => {
                  const pro = professionals.find((p) => p.id === nbProfessionalId);
                  if (!pro) return null;
                  return (
                    <div className="flex items-center gap-3 admin-card px-3 py-2 mb-3">
                      <span className="w-10 h-10 shrink-0 rounded-full bg-gold-100 text-gold-800 font-bold flex items-center justify-center">
                        {initialsOf(pro.name)}
                      </span>
                      <span className="text-sm font-semibold text-stone-900">{pro.name}</span>
                    </div>
                  );
                })()}
                <label className="block mb-3">
                  <span className="admin-label">Data *</span>
                  <input
                    type="date"
                    value={nbDate}
                    onChange={(e) => {
                      setNbDate(e.target.value);
                      setNbTime('');
                      loadNbSlots(nbServiceId, e.target.value, nbProfessionalId);
                    }}
                    className="mt-1 admin-input"
                  />
                </label>
                <div className="mb-3">
                  <span className="admin-label">Horário *</span>
                  {nbLoadingSlots ? (
                    <p className="text-sm text-stone-500 mt-1">Buscando horários...</p>
                  ) : nbSlots.length === 0 ? (
                    <p className="text-sm text-stone-500 mt-1">
                      Escolha o serviço e a data para ver os horários livres.
                    </p>
                  ) : nbSlots.filter((s) => s.status === 'free').length === 0 ? (
                    <p className="text-sm text-stone-500 mt-1">Sem horários livres neste dia.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2 mt-2">
                      {nbSlots
                        .filter((s) => s.status === 'free')
                        .map((s) => (
                          <button
                            key={s.start_time}
                            type="button"
                            onClick={() => setNbTime(s.start_time)}
                            className={`px-3 py-1.5 rounded-full text-sm font-semibold ${
                              nbTime === s.start_time
                                ? 'bg-gold-100 text-gold-800 border border-gold-500'
                                : 'bg-white border border-stone-300'
                            }`}
                          >
                            {s.start_time.slice(0, 5)}
                          </button>
                        ))}
                    </div>
                  )}
                </div>
                <p className="admin-group-title">2. Cliente</p>
                <div className="flex gap-2 mb-3">
                  {(['novo', 'procurar'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setNbClientTab(t)}
                      className={`flex-1 rounded-full py-2 text-sm font-semibold ${
                        nbClientTab === t ? 'bg-gold-100 text-gold-800 border border-gold-500' : 'bg-white border border-stone-300'
                      }`}
                    >
                      {t === 'novo' ? 'Nova cliente' : 'Procurar cliente'}
                    </button>
                  ))}
                </div>
                {nbClientTab === 'procurar' && (
                  <>
                    <input
                      value={nbClientSearch}
                      onChange={(e) => setNbClientSearch(e.target.value)}
                      placeholder="Buscar por nome ou WhatsApp..."
                      className="admin-input mb-2"
                    />
                    {nbClientSearch.trim().length > 1 && (
                      <div className="space-y-1 mb-3">
                        {registeredClients
                          .filter(
                            (c) =>
                              c.name.toLowerCase().includes(nbClientSearch.trim().toLowerCase()) ||
                              c.phone.includes(nbClientSearch.replace(/\D/g, '')),
                          )
                          .slice(0, 5)
                          .map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setNbCustomerName(c.name);
                                setNbCustomerPhone(c.phone);
                                setNbCustomerEmail(c.email || '');
                                setNbClientTab('novo');
                              }}
                              className="block w-full text-left admin-card px-3 py-2 text-sm"
                            >
                              <span className="font-semibold text-stone-900">{c.name}</span>
                              <span className="block text-xs text-stone-500">{c.phone}</span>
                            </button>
                          ))}
                      </div>
                    )}
                  </>
                )}
                <label className="block mb-3">
                  <span className="admin-label">Nome da cliente *</span>
                  <input
                    value={nbCustomerName}
                    onChange={(e) => setNbCustomerName(e.target.value)}
                    className="mt-1 admin-input"
                  />
                </label>
                <label className="block mb-3">
                  <span className="admin-label">WhatsApp *</span>
                  <input
                    value={nbCustomerPhone}
                    onChange={(e) => setNbCustomerPhone(e.target.value)}
                    placeholder="(21) 99999-9999"
                    inputMode="tel"
                    className="mt-1 admin-input"
                  />
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                  <label className="block">
                    <span className="admin-label">CPF</span>
                    <input
                      value={nbCustomerCpf}
                      onChange={(e) => setNbCustomerCpf(e.target.value)}
                      inputMode="numeric"
                      className="mt-1 admin-input"
                    />
                  </label>
                  <label className="block">
                    <span className="admin-label">E-mail</span>
                    <input
                      value={nbCustomerEmail}
                      onChange={(e) => setNbCustomerEmail(e.target.value)}
                      type="email"
                      className="mt-1 admin-input"
                    />
                  </label>
                </div>
                <p className="admin-group-title">3. Pagamento</p>
                <label className="block mb-3">
                  <span className="admin-label">Sinal recebido por</span>
                  <select
                    value={nbPaymentMethod}
                    onChange={(e) => setNbPaymentMethod(e.target.value as 'pix' | 'card')}
                    className="mt-1 admin-input"
                  >
                    <option value="pix">Pix</option>
                    <option value="card">Cartão</option>
                  </select>
                </label>
                <label className="block mb-4">
                  <span className="admin-label">Observações</span>
                  <input
                    value={nbNotes}
                    onChange={(e) => setNbNotes(e.target.value)}
                    className="mt-1 admin-input"
                  />
                </label>
                <div className="sticky bottom-0 bg-white py-3 flex flex-wrap items-center justify-between gap-3 border-t border-stone-200">
                  {(() => {
                    const svc = services.find((s) => s.id === nbServiceId);
                    if (!svc) {
                      return <span className="text-xs text-stone-500">Escolha o serviço para ver o total.</span>;
                    }
                    const deposit = calcAmountNowCents(svc.price_cents, depositConfigOf(svc), 'deposit');
                    return (
                      <span className="min-w-0">
                        <span className="block text-sm font-bold text-stone-900">Total {brl(svc.price_cents)}</span>
                        <span className="block text-xs text-stone-500">
                          Sinal {brl(deposit)} • Resta {brl(svc.price_cents - deposit)}
                        </span>
                      </span>
                    );
                  })()}
                  <span className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setDrawerOpen(false)}
                      className="admin-btn-secondary"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={nbSaving}
                      className="admin-btn-primary"
                    >
                      {nbSaving ? 'Criando...' : 'Criar agendamento'}
                    </button>
                  </span>
                </div>
              </form>
            </aside>
          </>
        )}
    </div>
  );
}
