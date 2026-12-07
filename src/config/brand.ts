// Identidade do estúdio — UM ÚNICO LUGAR para trocar nome, endereço,
// WhatsApp, iniciais do logo e o tema de Natal.
// As CORES e FONTES ficam em src/index.css (:root) + tailwind.config.js.

export const BRAND = {
  name: 'Lash Rhafinha Morais',
  shortName: 'Lash Rhafinha Morais',
  initials: 'R',
  tagline: 'Extensão de cílios • Jardim Primavera, Duque de Caxias',
  address: 'Jardim Primavera, Duque de Caxias (RJ)',
  whatsappNumber: '5521992185302',
  whatsappUrl: 'https://wa.me/5521992185302',
  instagram: 'https://www.instagram.com/lash.rhafinhamorais',
} as const;

// Neve de Natal — desligar depois das festas (janeiro) mudando para false.
export const SNOW_ENABLED = true;
