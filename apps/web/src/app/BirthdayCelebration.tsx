import { useEffect, useRef } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { PartyPopper, X } from 'lucide-react';
import { useI18n } from './i18n';

/** Duration of the firework overlay in milliseconds. */
const FIREWORK_DURATION_MS = 5000;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  hue: number;
}

/**
 * Post-login birthday celebration: a dismissible banner plus a short,
 * decorative firework overlay covering the visible viewport. The overlay
 * never receives pointer or keyboard input and removes itself after a few
 * seconds. With reduced motion only the banner is rendered.
 */
export function BirthdayCelebration() {
  const { t } = useI18n();
  const reducedMotion = prefersReducedMotion();

  return (
    <>
      {!reducedMotion && <FireworksOverlay />}
      <Alert
        className="mx-4 mt-4 w-auto md:mx-6"
        role="alert"
        aria-live="polite"
        data-testid="birthday-banner"
      >
        <PartyPopper />
        <AlertTitle>{t('birthday.title')}</AlertTitle>
        <AlertDescription>
          <div className="flex items-center gap-3">
            <span className="flex-1">{t('birthday.message')}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => window.dispatchEvent(new Event(BIRTHDAY_DISMISS_EVENT))}
              aria-label={t('birthday.close')}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    </>
  );
}

export const BIRTHDAY_DISMISS_EVENT = 'openclockwork:birthday-dismiss';

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function FireworksOverlay() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) {
      // Without a 2D context there is nothing to animate; end the overlay
      // on its own timer instead of leaking it.
      const fallbackTimeoutId = window.setTimeout(() => {
        window.dispatchEvent(new Event(BIRTHDAY_DISMISS_EVENT));
      }, FIREWORK_DURATION_MS);
      return () => window.clearTimeout(fallbackTimeoutId);
    }

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    let frame = 0;
    let rafId = 0;
    let timeoutId = 0;
    const particles: Particle[] = [];

    const burst = () => {
      const hue = Math.floor(Math.random() * 360);
      const x = canvas.width * (0.2 + Math.random() * 0.6);
      const y = canvas.height * (0.15 + Math.random() * 0.5);
      for (let i = 0; i < 36; i += 1) {
        const angle = (Math.PI * 2 * i) / 36;
        const speed = 1.5 + Math.random() * 2.5;
        particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 1,
          hue,
        });
      }
    };

    // End the overlay on its own so it never outlives the celebration.
    timeoutId = window.setTimeout(() => {
      window.cancelAnimationFrame(rafId);
      window.dispatchEvent(new Event(BIRTHDAY_DISMISS_EVENT));
    }, FIREWORK_DURATION_MS);

    const render = () => {
      context.clearRect(0, 0, canvas.width, canvas.height);
      frame += 1;
      if (frame % 30 === 0) burst();

      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const particle = particles[i];
        particle.x += particle.vx;
        particle.y += particle.vy;
        particle.vy += 0.03;
        particle.life -= 0.012;
        if (particle.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        context.beginPath();
        context.fillStyle = `hsla(${particle.hue}, 90%, 60%, ${particle.life})`;
        context.arc(particle.x, particle.y, 2, 0, Math.PI * 2);
        context.fill();
      }
      rafId = window.requestAnimationFrame(render);
    };
    rafId = window.requestAnimationFrame(render);

    return () => {
      window.clearTimeout(timeoutId);
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-50"
      data-testid="birthday-fireworks"
    />
  );
}
