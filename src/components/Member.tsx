import { lazy, Suspense, useEffect, useState, type CSSProperties } from "react";
import { QRCodeSVG } from "qrcode.react";
import { BookOpenCheck, Camera, ChevronRight, LockKeyhole } from "lucide-react";
import { Avatar, BotaoEditarPerfil, alturaTexto, pesoTexto } from "./Perfil";

// Modal carregado só quando o aluno abre (traz o Zod e o tratamento de imagem).
const EditarPerfil = lazy(() => import("./EditarPerfil"));
import { Badge, mesAno } from "./PainelMensalidades";
import type {
  AlunoProfile,
  ImcClassificacao,
  Aluno,
  Carteirinha,
  Financeiro,
  MensalidadeAtual,
  Attendance,
  GraduacaoHistorico,
  LojaVenda,
  Paginated,
} from "../types/contract";
import { api, errorMessage, HttpError } from "../lib/api";
import {
  Card,
  Loading,
  Notice,
  Table,
  Pager,
  Status,
  useResource,
  labels,
  brl,
  day,
  time,
} from "./ui";
import { MODALIDADE_COM_FAIXA } from "../types/contract";
import { FaixaVisual, legendaGrau } from "./Faixa";
import { Emblema, Simbolo } from "./Logo";

export function Member({ onDatabook }: { onDatabook?: () => void }) {
  const [revision, setRevision] = useState(0);
  const [card, setCard] = useState<Carteirinha>();
  const [cardError, setCardError] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [editando, setEditando] = useState(false);
  const [modalCarregado, setModalCarregado] = useState(false);
  const abrirEdicao = () => {
    setModalCarregado(true);
    setEditando(true);
  };
  const profile = useResource<Aluno>("/me/perfil", revision);
  const payments = useResource<Financeiro[]>("/me/mensalidades", revision);
  // Mês atual com a MESMA regra do painel do gestor (pendente até entrar no caixa).
  const atual = useResource<MensalidadeAtual | null>("/me/mensalidades/atual", revision);
  const ranks = useResource<GraduacaoHistorico[]>("/me/graduacoes", revision);
  const [page, setPage] = useState(1);
  const [purchasePage, setPurchasePage] = useState(1);
  const attendance = useResource<Paginated<Attendance>>(`/me/presencas?page=${page}`, revision);
  const purchases = useResource<Paginated<LojaVenda & { produto_nome: string }>>(
    `/me/compras?page=${purchasePage}`,
    revision,
  );
  useEffect(() => {
    const controller = new AbortController();
    let renew: ReturnType<typeof setTimeout>;
    let expire: ReturnType<typeof setTimeout>;
    let loading = false;
    async function load() {
      if (loading || controller.signal.aborted) return;
      loading = true;
      try {
        const value = await api<Carteirinha>("/me/carteirinha", { signal: controller.signal });
        if (controller.signal.aborted) return;
        setCard(value);
        setCardError("");
        setBlocked(false);
        clearTimeout(expire);
        expire = setTimeout(
          () => setCard(undefined),
          Math.max(1, Date.parse(value.qr_expires_at) - Date.now()),
        );
        renew = setTimeout(
          () => void load(),
          Math.max(1000, Date.parse(value.qr_expires_at) - Date.now() - 10000),
        );
      } catch (e) {
        if (controller.signal.aborted) return;
        setCard(undefined);
        setCardError(errorMessage(e));
        setBlocked(e instanceof HttpError && e.code === "CARTEIRINHA_BLOQUEADA");
        renew = setTimeout(() => void load(), 30000);
      } finally {
        loading = false;
      }
    }
    void load();
    const visible = () => {
      if (!document.hidden) {
        clearTimeout(renew);
        clearTimeout(expire);
        setCard(undefined);
        void load();
      }
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      controller.abort();
      clearTimeout(renew);
      clearTimeout(expire);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [revision]);
  return (
    <>
      <Card
        title="Minha carteirinha"
        action={
          <button className="secondary" onClick={() => setRevision((v) => v + 1)}>
            Atualizar
          </button>
        }
      >
        <Loading {...profile} />
        <Notice error={cardError} />
        {profile.data && (
          <section className="member @container">
            {/* Marca d'água: o símbolo da escola, grande e quase transparente */}
            <Simbolo
              monocromo
              className="pointer-events-none absolute top-1/2 -right-[12%] -z-10 w-[78%] max-w-[34rem] -translate-y-1/2 text-primary opacity-[0.07]"
            />
            <div className="member-top">
              <strong>
                <Emblema className="size-6" />
                JIU JITSU ESCOLA
              </strong>
              <span>MEMBRO OFICIAL</span>
            </div>
            {/*
              Leitura imediata: identidade (foto, matrícula, nome em largura
              total) + IMC à esquerda e o QR grande, em fundo branco, como peça
              central. Em cartão estreito (celular) tudo empilha e o QR ocupa a
              largura útil; a partir de ~34rem de cartão o QR vai para a direita.
            */}
            <div className="mt-9 grid gap-8 @[34rem]:grid-cols-[minmax(0,1fr)_17rem] @[34rem]:items-center @[34rem]:gap-10 max-[720px]:mt-7">
              <div className="@container grid min-w-0 gap-6">
                <div className="flex min-w-0 items-center gap-4">
                  <button
                    type="button"
                    onClick={abrirEdicao}
                    aria-label="Trocar foto de perfil"
                    className="member-avatar relative shrink-0 overflow-hidden p-0"
                  >
                    <Avatar
                      nome={profile.data.nome}
                      foto={profile.data.perfil.foto_url}
                      className="size-full"
                    />
                    <span className="absolute right-0 bottom-0 grid size-6 place-items-center rounded-tl-lg bg-primary-strong text-on-primary">
                      <Camera size={13} aria-hidden="true" />
                    </span>
                  </button>
                  <div className="min-w-0 flex-1">
                    <span className={ROTULO}>Aluno</span>
                    <p className="mt-1 font-mono text-xs text-text-muted">
                      Matrícula {profile.data.perfil.numero_matricula}
                    </p>
                  </div>
                  <BotaoEditarPerfil onClick={abrirEdicao} />
                </div>
                <div className="grid min-w-0 gap-4">
                  <NomeAluno nome={profile.data.nome} />
                  <Graduacao perfil={profile.data.perfil} />
                </div>
                <Imc perfil={profile.data.perfil} onInformar={abrirEdicao} />
              </div>
              <QrCarteirinha token={card?.qr_token} bloqueada={blocked} />
            </div>
            <div className="member-foot">
              <div>
                <span>MODALIDADE</span>
                <strong>{labels[profile.data.perfil.modalidade]}</strong>
              </div>
              <div>
                <span>PRESENÇAS</span>
                <strong>{profile.data.perfil.total_presencas}</strong>
              </div>
            </div>
          </section>
        )}
        {profile.data && modalCarregado && (
          <Suspense fallback={null}>
            <EditarPerfil
              nome={profile.data.nome}
              perfil={profile.data.perfil}
              aberto={editando}
              onClose={() => setEditando(false)}
              onSaved={() => setRevision((v) => v + 1)}
            />
          </Suspense>
        )}
        {card && <p className="cell-note">QR renovado automaticamente. Apresente na recepção.</p>}
        {profile.data && onDatabook && (
          <button
            type="button"
            onClick={onDatabook}
            className="group btn-cta mt-5 flex w-full items-center gap-4 rounded-2xl px-5 py-4 text-left"
          >
            <BookOpenCheck size={26} aria-hidden="true" className="shrink-0" />
            <span className="min-w-0 flex-1">
              <strong className="block font-display text-xl leading-none font-black tracking-wide uppercase">
                Meu Databook
              </strong>
              <span className="mt-1 block text-xs font-light opacity-90">
                Técnicas da faixa, treinos, metas e vídeos
              </span>
            </span>
            <ChevronRight
              size={22}
              aria-hidden="true"
              className="shrink-0 transition-transform group-hover:translate-x-1"
            />
          </button>
        )}
        {blocked && (
          <p>
            Regularize as mensalidades na recepção. Após a confirmação do pagamento, a carteirinha é
            liberada automaticamente. <a href="#minhas-mensalidades">Ver mensalidades</a>
          </p>
        )}
      </Card>
      <div id="minhas-mensalidades">
        <Card title="Minhas mensalidades">
          <Loading {...atual} />
          {atual.data && <MesAtual m={atual.data} />}
          <Loading {...payments} />
          {payments.data?.length === 0 ? (
            <p className="text-sm text-text-muted">
              Histórico: nenhuma cobrança lançada pela academia ainda.
            </p>
          ) : (
            <Table headers={["Vencimento", "Valor", "Status", "Pagamento"]} empty={false}>
              {payments.data?.map((p) => (
                <tr key={p.payment_id}>
                  <td>{day(p.data_vencimento)}</td>
                  <td>{brl(p.valor)}</td>
                  <td>
                    <Status value={p.status} />
                  </td>
                  <td>{p.data_pagamento ? day(p.data_pagamento) : "—"}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>
      <Card title="Minhas presenças">
        <Loading {...attendance} />
        <Table headers={["Entrada", "Saída"]} empty={attendance.data?.data.length === 0}>
          {attendance.data?.data.map((a) => (
            <tr key={a.attendance_id}>
              <td>{time(a.check_in)}</td>
              <td>{a.check_out ? time(a.check_out) : "Em treino"}</td>
            </tr>
          ))}
        </Table>
        <Pager page={page} total={attendance.data?.total ?? 0} onPage={setPage} />
      </Card>
      <Card title="Minhas graduações">
        <Loading {...ranks} />
        <Table headers={["Data", "Faixa", "Grau"]} empty={ranks.data?.length === 0}>
          {ranks.data?.map((g) => (
            <tr key={g.id}>
              <td>{day(g.data_graduacao)}</td>
              <td>{g.faixa_nova}</td>
              <td>{g.graduacao_nova}</td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card title="Minhas compras">
        <Loading {...purchases} />
        <Table
          headers={["Data", "Produto", "Quantidade", "Valor"]}
          empty={purchases.data?.data.length === 0}
        >
          {purchases.data?.data.map((p) => (
            <tr key={p.sale_id}>
              <td>{time(p.data_venda)}</td>
              <td>{p.produto_nome}</td>
              <td>{p.quantidade}</td>
              <td>{brl(p.valor_total)}</td>
            </tr>
          ))}
        </Table>
        <Pager page={purchasePage} total={purchases.data?.total ?? 0} onPage={setPurchasePage} />
      </Card>
    </>
  );
}

/** Data (fuso de São Paulo) de um timestamp ISO. */
const diaSP = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/**
 * Situação do mês atual, igual à linha do aluno no painel do gestor:
 * "pendente" até existir a entrada no caixa, inclusive sem cobrança lançada.
 */
function MesAtual({ m }: { m: MensalidadeAtual }) {
  const pago = m.status === "pago";
  return (
    <section
      aria-label="Mensalidade do mês atual"
      className={`mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-2xl border border-l-4 border-border bg-surface-raised px-4 py-4 ${
        pago ? "border-l-success" : "border-l-danger"
      }`}
    >
      <div className="min-w-0">
        <p className="text-[10px] font-extrabold tracking-[0.14em] text-text-muted uppercase">
          Mês atual · {mesAno(m.competencia)}
        </p>
        <p className="mt-1 text-base font-semibold text-text-main">
          {m.valor ? brl(m.valor) : "Valor a confirmar na recepção"}
        </p>
        <p className="mt-0.5 text-xs text-text-muted">
          {pago && m.pago_em ? `Pago em ${diaSP(m.pago_em)}` : `Vence em ${day(m.data_vencimento)}`}
          {!m.cobranca_gerada && " · cobrança ainda não lançada pela academia"}
        </p>
      </div>
      <Badge status={m.status} />
    </section>
  );
}

const ROTULO = "block text-[10px] font-extrabold tracking-[0.16em] text-text-muted uppercase";

/**
 * Nome sem "picotar": quebra só entre palavras (text-wrap: balance distribui
 * as linhas) e a fonte se ajusta à largura do cartão (cqi) pela palavra mais
 * longa, para ela caber inteira. Teto de 28px e peso 700: imponente sem dominar
 * o cartão; nomes longos (3+ linhas) reduzem até 18px.
 * overflow-wrap fica só como última defesa contra uma "palavra" absurda.
 */
function NomeAluno({ nome }: { nome: string }) {
  const palavras = nome.trim().split(/\s+/);
  const maior = Math.max(...palavras.map((p) => p.length));
  // ~0,56em por letra maiúscula na Barlow Condensed 700; mínimo de 12 contém nomes curtos
  const largura = Math.max(12, maior, Math.ceil(nome.length / 2));
  return (
    <h2
      style={{ "--letras": largura } as CSSProperties}
      className="min-w-0 font-display text-[clamp(1.125rem,calc(100cqi/(var(--letras)*0.56)),1.75rem)] leading-[1.05] font-bold tracking-[0.03em] text-balance text-text-main uppercase [overflow-wrap:break-word]"
    >
      {nome}
    </h2>
  );
}

/**
 * Jiu-Jitsu: faixa desenhada + legenda pequena (o texto é a informação
 * acessível; a barra é decorativa). Demais modalidades: só o nível técnico.
 */
function Graduacao({ perfil }: { perfil: AlunoProfile }) {
  if (perfil.modalidade !== MODALIDADE_COM_FAIXA)
    return (
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-text-main">
        <span className={ROTULO}>Nível</span>
        <strong className="font-semibold">{perfil.faixa}</strong>
      </p>
    );
  return (
    <section aria-label="Graduação" className="grid min-w-0 gap-2">
      <FaixaVisual faixa={perfil.faixa} graus={perfil.graduacao_nivel} />
      <p className="text-xs text-text-muted">
        {perfil.faixa} · {legendaGrau(perfil.graduacao_nivel)}
      </p>
    </section>
  );
}

/**
 * QR em fundo branco com bordas arredondadas (contraste máximo para o leitor
 * da recepção, mesmo no tema escuro). Ocupa a largura útil até ~17rem. Sem QR
 * (carregando ou bloqueada) o espaço é mantido: o cartão não "pula".
 */
function QrCarteirinha({ token, bloqueada }: { token?: string; bloqueada: boolean }) {
  const caixa = "mx-auto aspect-square w-full max-w-[17rem] rounded-2xl";
  if (!token)
    return (
      <div
        className={`${caixa} grid place-items-center border border-dashed border-border-strong bg-surface-raised/60 p-6 text-center text-sm text-text-muted`}
      >
        {bloqueada ? (
          <span className="grid justify-items-center gap-2">
            <LockKeyhole size={28} aria-hidden="true" className="text-danger" />
            QR indisponível enquanto houver pendência
          </span>
        ) : (
          <span className="animate-pulse">Gerando QR Code…</span>
        )}
      </div>
    );
  return (
    <div
      className={`${caixa} bg-accent p-3 shadow-[0_18px_40px_-18px_color-mix(in_srgb,var(--color-primary)_55%,transparent)]`}
    >
      <QRCodeSVG
        value={token}
        size={256}
        marginSize={2}
        level="M"
        title="Carteirinha temporária para leitura na recepção"
        style={{ width: "100%", height: "auto", display: "block" }}
      />
    </div>
  );
}

const IMC_ROTULO: Record<Exclude<ImcClassificacao, "menor_de_idade">, string> = {
  abaixo_do_peso: "Abaixo do peso",
  normal: "Peso normal",
  sobrepeso: "Sobrepeso",
  obesidade: "Obesidade",
};
// Sem alarmismo: só "normal" ganha cor de sucesso; obesidade em vermelho suave.
const IMC_COR: Record<Exclude<ImcClassificacao, "menor_de_idade">, string> = {
  abaixo_do_peso: "border-border-strong text-text-main",
  normal: "border-success/50 bg-success/15 text-success",
  sobrepeso: "border-border-strong text-text-main",
  obesidade: "border-danger/60 bg-danger/15 text-danger",
};
const umaCasa = (v: number) =>
  v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * IMC em destaque (valor + classificação, calculado pela API) e, logo abaixo,
 * altura e peso em letra pequena: informação presente sem poluir o cartão.
 * A edição das medidas fica no lápis.
 */
function Imc({ perfil, onInformar }: { perfil: AlunoProfile; onInformar: () => void }) {
  const c = perfil.imc_classificacao;
  const temMedida = perfil.altura != null || perfil.peso != null;
  return (
    <section
      aria-label="IMC"
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-5"
    >
      <span className={ROTULO}>IMC</span>
      {perfil.imc == null ? (
        <button
          type="button"
          onClick={onInformar}
          className="min-h-8 text-sm font-bold text-primary-soft underline-offset-4 hover:underline"
        >
          Informar altura e peso
        </button>
      ) : (
        <>
          <strong className="font-display text-2xl leading-none font-extrabold text-text-main tabular-nums">
            {umaCasa(perfil.imc)}
          </strong>
          {c && c !== "menor_de_idade" ? (
            <strong
              className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${IMC_COR[c]}`}
            >
              {IMC_ROTULO[c]}
            </strong>
          ) : (
            c === "menor_de_idade" && (
              <small className="text-xs text-text-muted">avaliar pela curva por idade</small>
            )
          )}
        </>
      )}
      {temMedida && (
        <p className="basis-full text-xs text-text-muted tabular-nums">
          Altura {alturaTexto(perfil.altura)}{" "}
          <span aria-hidden="true" className="mx-1 text-border-strong">
            ·
          </span>{" "}
          Peso {pesoTexto(perfil.peso)}
        </p>
      )}
    </section>
  );
}
