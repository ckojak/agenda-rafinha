// Neve de Natal — forte só no topo (sobre o hero), bem fraca nas áreas
// de conteúdo, para nunca atrapalhar a leitura de nome, preço ou botão.
// Flocos brancos e dourados, sem bloquear cliques, abaixo de modais e do
// botão fixo. Respeita prefers-reduced-motion.
// Para desligar depois das festas: SNOW_ENABLED = false em src/config/brand.ts.
import { useEffect, useRef } from 'react';
import { SNOW_ENABLED } from '../config/brand';

type Flake = {
  x: number;
  y: number;
  r: number;
  speed: number;
  drift: number;
  phase: number;
  opacity: number;
  color: string;
};

const COLORS = ['#FFFFFF', '#FFFFFF', '#E3C170', '#E3C170', '#F2E3B8'];

export default function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!SNOW_ENABLED) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let flakes: Flake[] = [];
    let w = 0;
    let h = 0;

    function seed() {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas!.width = w;
      canvas!.height = h;
      // 40 no celular, 70 no desktop
      const count = w < 640 ? 40 : 70;
      flakes = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        // diâmetro entre 4 e 9 px
        r: 2 + Math.random() * 2.5,
        speed: 0.5 + Math.random() * 1.2,
        drift: 0.3 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
        opacity: 0.6 + Math.random() * 0.35,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
      }));
    }

    function tick() {
      // Força da neve: 100% sobre o topo (hero), no máximo 35% abaixo dele.
      const hero = document.getElementById('hero');
      const heroBottom = hero ? hero.getBoundingClientRect().bottom : 0;
      ctx!.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.speed;
        f.phase += 0.012;
        f.x += Math.sin(f.phase) * f.drift * 0.45;
        if (f.y > h + 6) {
          f.y = -6;
          f.x = Math.random() * w;
        }
        const overHero = f.y < heroBottom;
        const strength = overHero ? 1 : 0.35;
        const radius = overHero ? f.r : f.r * 0.7;
        ctx!.beginPath();
        ctx!.arc(f.x, f.y, radius, 0, Math.PI * 2);
        ctx!.fillStyle = f.color;
        ctx!.globalAlpha = f.opacity * strength;
        ctx!.shadowColor = f.color;
        ctx!.shadowBlur = overHero ? 6 : 3;
        ctx!.fill();
        ctx!.shadowBlur = 0;
        ctx!.globalAlpha = 1;
      }
      raf = requestAnimationFrame(tick);
    }

    seed();
    raf = requestAnimationFrame(tick);
    window.addEventListener('resize', seed);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', seed);
    };
  }, []);

  if (!SNOW_ENABLED) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-30"
    />
  );
}
