import { useEffect, useState } from "react";

/**
 * Marca Jiu Jitsu Escola.
 *
 * O símbolo (hexágono de três faixas em volta de um triângulo vazado) é SVG
 * vetorial: nítido em qualquer tamanho e sem baixar imagem. O emblema é o
 * símbolo sobre o disco dourado com anel branco (avatar oficial da escola).
 * O wordmark é texto HTML, lido por leitores de tela via `sr-only`.
 *
 *   responsive → emblema + wordmark; abaixo de 360px só o emblema
 *   collapsed  → só o emblema (header compacto ao rolar)
 */
export const NOME_ESCOLA = "Jiu Jitsu Escola";

/** Símbolo puro, nas três cores da marca (viewBox 400 × 345). */
export function Simbolo({
  className = "",
  monocromo = false,
}: {
  className?: string;
  /** Uma cor só (currentColor), com as faces diferenciadas por opacidade: marca d'água. */
  monocromo?: boolean;
}) {
  const face = (cor: string, opacidade: number) =>
    monocromo ? { className: "fill-current", fillOpacity: opacidade } : { className: cor };
  return (
    <svg viewBox="0 0 400 345" aria-hidden="true" className={className}>
      {/* topo */}
      <polygon points="135,0 272,0 334,115 66,115" {...face("fill-escola-simbolo-escuro", 1)} />
      {/* esquerda */}
      <polygon
        points="66,115 200,115 133,232 68,345 0,230"
        {...face("fill-escola-simbolo-claro", 0.55)}
      />
      {/* direita */}
      <polygon
        points="200,115 334,115 400,230 332,345 267,232"
        {...face("fill-escola-simbolo-medio", 0.75)}
      />
      {/* base */}
      <polygon points="133,232 267,232 332,345 68,345" {...face("fill-escola-simbolo-escuro", 1)} />
    </svg>
  );
}

/** Símbolo no disco dourado com anel branco. */
export function Emblema({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className={className}>
      <circle cx="50" cy="50" r="50" className="fill-escola-gold" />
      <circle
        cx="50"
        cy="50"
        r="44.5"
        fill="none"
        strokeWidth="2.2"
        className="stroke-escola-white"
      />
      <svg x="23" y="27.5" width="54" height="46.6" viewBox="0 0 400 345">
        <Simbolo />
      </svg>
    </svg>
  );
}

type Variant = "responsive" | "full" | "compact" | "icon";

const EMBLEM_SIZE: Record<Variant, string> = {
  responsive: "size-12 sm:size-14 lg:size-20",
  full: "size-28 sm:size-36",
  compact: "size-11",
  icon: "size-10",
};

const WORDMARK_SIZE: Record<Variant, string> = {
  responsive: "text-[13px] sm:text-[14px] lg:text-[17px]",
  full: "text-[20px] sm:text-[24px]",
  compact: "text-[12px]",
  icon: "",
};

export function Logo({
  variant = "responsive",
  collapsed = false,
  stacked = false,
  className = "",
}: {
  variant?: Variant;
  /** Força o emblema e esconde o wordmark (header compacto). */
  collapsed?: boolean;
  /** Emblema acima do wordmark (splash / hero). */
  stacked?: boolean;
  /** Mantido por compatibilidade: o emblema é SVG em linha, não há o que priorizar. */
  priority?: boolean;
  className?: string;
}) {
  const iconOnly = variant === "icon" || collapsed;
  return (
    <span
      className={`inline-flex items-center ${stacked ? "flex-col gap-4 text-center" : "gap-3"} ${className}`}
    >
      <span className="sr-only">{NOME_ESCOLA}</span>
      <Emblema
        className={`${collapsed ? "size-10" : EMBLEM_SIZE[variant]} shrink-0 drop-shadow-[0_6px_18px_color-mix(in_srgb,var(--color-primary)_28%,transparent)] transition-[width,height] duration-300`}
      />
      {variant !== "icon" && (
        <Wordmark
          hidden={iconOnly}
          stacked={stacked}
          className={`${WORDMARK_SIZE[variant]} ${variant === "responsive" ? "max-[359px]:hidden" : ""}`}
        />
      )}
    </span>
  );
}

/**
 * Tipografia da camiseta: "Jiu / Jitsu / Escola" em bloco, com o filete
 * vertical separando do símbolo. Empilhada (hero): "Jiu Jitsu" e "Escola"
 * centralizados. Escala por font-size (em).
 */
export function Wordmark({
  hidden = false,
  stacked = false,
  className = "",
}: {
  hidden?: boolean;
  stacked?: boolean;
  className?: string;
}) {
  const texto = "font-display font-extrabold tracking-[-0.01em] text-text-main";
  return (
    <span
      aria-hidden="true"
      className={`flex select-none overflow-hidden leading-[0.92] transition-all duration-300 ${
        stacked ? "flex-col items-center" : "items-stretch gap-[0.7em]"
      } ${hidden ? "max-w-0 opacity-0" : "max-w-[16em] opacity-100"} ${className}`}
    >
      {stacked ? (
        <>
          <span className={`${texto} text-[2em] uppercase`}>Jiu Jitsu</span>
          <span className="mt-[0.3em] flex items-center gap-[0.6em] text-[1.05em] font-bold tracking-[0.42em] text-primary-soft uppercase">
            <i className="h-px w-[1.6em] bg-current" />
            Escola
            <i className="h-px w-[1.6em] bg-current" />
          </span>
        </>
      ) : (
        <>
          <i className="w-[0.12em] shrink-0 rounded-full bg-text-main/70" />
          <span className="flex flex-col justify-center">
            <span className={`${texto} text-[1.15em]`}>Jiu</span>
            <span className={`${texto} text-[1.15em]`}>Jitsu</span>
            <span className="font-display text-[1.15em] font-extrabold tracking-[-0.01em] text-primary-soft">
              Escola
            </span>
          </span>
        </>
      )}
    </span>
  );
}

/** true quando a janela rolou além de `threshold` px. */
export function useScrolled(threshold = 24) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > threshold);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [threshold]);
  return scrolled;
}
