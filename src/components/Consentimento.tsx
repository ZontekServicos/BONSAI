import { useEffect, useRef, useState } from "react";
import { Cookie } from "lucide-react";

/**
 * Documentos legais públicos (LGPD): abrem SEM login, por rota própria, para o
 * titular poder ler antes de entrar. O conteúdo fica em Legal.tsx (lazy).
 */
export const DOCUMENTOS_LEGAIS = {
  "/termos": "Termos de Uso",
  "/privacidade": "Política de Privacidade",
  "/seguranca": "Segurança do Site",
} as const;
export type RotaLegal = keyof typeof DOCUMENTOS_LEGAIS;

/** Canal público configurado no build; o mesmo valor é usado nos documentos legais. */
export const CONTATO_PRIVACIDADE = import.meta.env.VITE_CONTATO_PRIVACIDADE?.trim();

const linkContato = CONTATO_PRIVACIDADE
  ? CONTATO_PRIVACIDADE.includes("@")
    ? `mailto:${CONTATO_PRIVACIDADE}`
    : CONTATO_PRIVACIDADE
  : undefined;

export const rotaLegal = (pathname: string): RotaLegal | null => {
  const p = pathname.replace(/\/$/, "");
  return p in DOCUMENTOS_LEGAIS ? (p as RotaLegal) : null;
};

/** Links discretos do rodapé do login (e das próprias páginas legais). */
export function LinksLegais({ className = "" }: { className?: string }) {
  return (
    <nav aria-label="Documentos legais" className={className}>
      {/* Sem separador "·": ao quebrar linha em 320px ele sobrava sozinho no início. */}
      <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-0.5 text-xs text-text-muted">
        {Object.entries(DOCUMENTOS_LEGAIS).map(([href, rotulo]) => (
          <li key={href}>
            <a
              href={href}
              className="inline-flex min-h-8 items-center rounded px-1 underline decoration-border-strong underline-offset-4 transition hover:text-text-main hover:decoration-primary focus-visible:outline-primary"
            >
              {rotulo}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// v1: só cookie essencial + Google Fonts. Mudou o uso de cookies ⇒ nova versão ⇒ aviso volta.
const CHAVE = "bonsai.cookies";
const VERSAO = "2026-11";

function jaRespondeu() {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) ?? "null") as { versao?: string } | null;
    return v?.versao === VERSAO;
  } catch {
    // Sem storage (aba privativa/bloqueado): mostra o aviso; não é erro.
    return false;
  }
}

/**
 * Aviso de cookies no rodapé, na primeira visita. Não é modal: não bloqueia o
 * login nem prende o foco. Reserva espaço no fim da página (padding do body)
 * para nunca cobrir o botão "Entrar" em telas baixas.
 */
export function AvisoCookies() {
  const [visivel, setVisivel] = useState(() => !jaRespondeu());
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!visivel || !el) return;
    const reservar = () => (document.body.style.paddingBottom = `${el.offsetHeight}px`);
    reservar();
    const ro = new ResizeObserver(reservar);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.body.style.paddingBottom = "";
    };
  }, [visivel]);
  if (!visivel) return null;
  function aceitar() {
    try {
      localStorage.setItem(
        CHAVE,
        JSON.stringify({ versao: VERSAO, aceito_em: new Date().toISOString() }),
      );
    } catch {
      // segue: o aviso some nesta visita mesmo sem conseguir lembrar
    }
    setVisivel(false);
  }
  return (
    <section
      ref={ref}
      role="region"
      aria-label="Aviso de cookies"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-border-strong bg-surface/95 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-12px_40px_-12px_color-mix(in_srgb,var(--color-secondary)_80%,transparent)] backdrop-blur-md animate-alert-in"
    >
      <div className="mx-auto flex max-w-4xl flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
        <p className="flex min-w-0 flex-1 items-start gap-3 text-[13px] leading-relaxed text-text-main">
          <Cookie size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-primary-soft" />
          <span>
            Usamos apenas um <strong>cookie essencial</strong> para manter sua sessão segura. Não
            usamos cookies de publicidade nem de rastreamento. Dúvidas?{" "}
            {linkContato ? (
              <a
                href={linkContato}
                className="font-semibold text-primary-soft underline underline-offset-4"
              >
                {CONTATO_PRIVACIDADE}
              </a>
            ) : (
              "Fale com a recepção da academia."
            )}
          </span>
        </p>
        <div className="flex shrink-0 gap-2">
          <a
            href="/privacidade#cookies"
            className="inline-flex h-10 flex-1 items-center justify-center rounded-full border border-border-strong px-5 text-sm font-semibold text-text-main transition hover:border-text-muted hover:bg-surface-raised focus-visible:outline-primary sm:flex-none"
          >
            Saber mais
          </a>
          <button
            type="button"
            onClick={aceitar}
            className="inline-flex h-10 flex-1 items-center justify-center rounded-full bg-primary-strong px-6 text-sm font-bold text-text-main transition hover:brightness-110 focus-visible:outline-primary sm:flex-none"
          >
            Aceitar
          </button>
        </div>
      </div>
    </section>
  );
}
