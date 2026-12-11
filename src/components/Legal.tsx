import { useEffect, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Logo } from "./Logo";
import {
  CONTATO_PRIVACIDADE,
  DOCUMENTOS_LEGAIS,
  LinksLegais,
  type RotaLegal,
} from "./Consentimento";

/**
 * Termos de Uso, Política de Privacidade e Segurança do Site: páginas públicas
 * (/termos, /privacidade, /seguranca), abertas antes do login.
 *
 * O texto descreve o que o sistema FAZ hoje (dados coletados, cookie de sessão,
 * Argon2, QR assinado etc.). Mudou o tratamento de dados ⇒ atualizar aqui e a
 * VERSAO. Revisão jurídica recomendada antes de publicar.
 */
const VERSAO = "novembro de 2026";
const CONTROLADOR = "Jiu Jitsu Escola";
function Contato() {
  if (!CONTATO_PRIVACIDADE)
    return <>pela recepção da academia, pessoalmente ou pelos canais oficiais de atendimento</>;
  const email = CONTATO_PRIVACIDADE.includes("@");
  return (
    <>
      pelo canal{" "}
      <a
        href={email ? `mailto:${CONTATO_PRIVACIDADE}` : CONTATO_PRIVACIDADE}
        className="font-semibold text-primary-soft underline underline-offset-4"
      >
        {CONTATO_PRIVACIDADE}
      </a>{" "}
      ou pela recepção da academia
    </>
  );
}

function Secao({ id, titulo, children }: { id?: string; titulo: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 border-t border-border pt-7">
      <h2 className="font-display text-2xl font-extrabold tracking-tight text-text-main uppercase">
        {titulo}
      </h2>
      <div className="mt-3 grid gap-3 text-[15px] leading-relaxed text-text-muted [&_li]:pl-1 [&_strong]:text-text-main [&_ul]:grid [&_ul]:list-disc [&_ul]:gap-1.5 [&_ul]:pl-5">
        {children}
      </div>
    </section>
  );
}

function Termos() {
  return (
    <>
      <Secao titulo="1. Sobre o sistema">
        <p>
          Este é o sistema de gestão da <strong>{CONTROLADOR}</strong>. Por ele, alunos,
          responsáveis e equipe acompanham carteirinha digital, presenças, turmas, graduações,
          mensalidades e compras na loja da academia. Ao entrar, você concorda com estes Termos e
          declara ter lido a{" "}
          <a href="/privacidade" className="text-primary-soft underline underline-offset-4">
            Política de Privacidade
          </a>
          .
        </p>
      </Secao>
      <Secao titulo="2. Conta e acesso">
        <ul>
          <li>As contas são criadas pela academia ou por convite enviado por ela.</li>
          <li>
            Seu e-mail e sua senha são <strong>pessoais e intransferíveis</strong>. Não compartilhe
            seus dados de acesso; a academia nunca pede sua senha.
          </li>
          <li>
            Mantenha seus dados de cadastro corretos e atualizados. Avise a academia se suspeitar de
            uso indevido da sua conta.
          </li>
          <li>
            Alunos menores de 18 anos têm o cadastro feito pelo responsável legal, que responde pelo
            uso da conta e recebe as comunicações financeiras.
          </li>
        </ul>
      </Secao>
      <Secao titulo="3. Carteirinha digital">
        <ul>
          <li>
            O QR Code da carteirinha é <strong>temporário</strong> e se renova sozinho. Ele é
            pessoal e serve só para registrar a sua entrada na recepção.
          </li>
          <li>
            A carteirinha pode ser bloqueada enquanto houver mensalidade em atraso ou matrícula
            inativa. Ela volta a funcionar automaticamente depois da regularização.
          </li>
          <li>
            O IMC exibido é apenas informativo, calculado a partir das medidas que você informa, e
            não substitui avaliação de um profissional de saúde.
          </li>
        </ul>
      </Secao>
      <Secao titulo="4. Mensalidades e loja">
        <p>
          Valores, vencimentos e baixas de pagamento são lançados pela academia. Uma mensalidade só
          aparece como paga depois que o pagamento é confirmado no caixa. Dúvidas sobre cobranças
          devem ser tratadas com a recepção.
        </p>
      </Secao>
      <Secao titulo="5. Uso adequado">
        <p>Não é permitido:</p>
        <ul>
          <li>acessar ou tentar acessar dados de outras pessoas;</li>
          <li>copiar, compartilhar ou reproduzir o QR Code de outra pessoa;</li>
          <li>
            usar robôs, testar vulnerabilidades sem autorização ou sobrecarregar o sistema de
            propósito.
          </li>
        </ul>
        <p>O descumprimento pode levar à suspensão do acesso, sem prejuízo de outras medidas.</p>
      </Secao>
      <Secao titulo="6. Disponibilidade e alterações">
        <p>
          A academia trabalha para manter o sistema disponível, mas ele pode passar por manutenção
          ou instabilidade. Estes Termos podem ser atualizados; a versão vigente fica sempre nesta
          página, com a data da última atualização.
        </p>
        <p>Estes Termos seguem a legislação brasileira.</p>
      </Secao>
    </>
  );
}

function Privacidade() {
  return (
    <>
      <Secao titulo="1. Quem cuida dos seus dados">
        <p>
          A <strong>{CONTROLADOR}</strong> é a controladora dos dados pessoais tratados neste
          sistema, nos termos da Lei Geral de Proteção de Dados (Lei nº 13.709/2018, LGPD). Para
          falar com o encarregado de dados, entre em contato <Contato />.
        </p>
      </Secao>
      <Secao titulo="2. Dados que tratamos">
        <ul>
          <li>
            <strong>Identificação:</strong> nome, e-mail, CPF, RG, data de nascimento, gênero e
            número de matrícula.
          </li>
          <li>
            <strong>Contato e endereço:</strong> WhatsApp, endereço, bairro, cidade e CEP; contato
            de emergência.
          </li>
          <li>
            <strong>Responsável legal</strong> de alunos menores de 18 anos: nome, parentesco e
            telefones.
          </li>
          <li>
            <strong>Saúde (dado sensível):</strong> tipo sanguíneo, condições médicas, lesões e
            medicação contínua, informados na ficha; altura e peso, informados por você, usados para
            o cálculo do IMC.
          </li>
          <li>
            <strong>Imagem:</strong> foto de perfil, opcional. Antes do envio, o próprio aplicativo
            reduz a foto e remove metadados como localização (GPS).
          </li>
          <li>
            <strong>Treino:</strong> modalidade, faixa, graduações, turmas e registros de presença.
          </li>
          <li>
            <strong>Financeiro:</strong> mensalidades, pagamentos e compras na loja.
          </li>
          <li>
            <strong>Acesso:</strong> endereço IP, navegador e horário das sessões, usados para
            segurança.
          </li>
        </ul>
      </Secao>
      <Secao titulo="3. Para que usamos e com qual base legal">
        <ul>
          <li>
            <strong>Matrícula, carteirinha, presenças e mensalidades:</strong> execução do contrato
            com o aluno (art. 7º, V).
          </li>
          <li>
            <strong>Registros financeiros:</strong> cumprimento de obrigações legais e fiscais (art.
            7º, II).
          </li>
          <li>
            <strong>Dados de saúde e contato de emergência:</strong> proteção da vida e da
            integridade física durante o treino (art. 11, II, "e") e consentimento dado na ficha de
            cadastro (art. 11, I). São visíveis apenas para a equipe da academia e para o próprio
            aluno.
          </li>
          <li>
            <strong>Uso de imagem para divulgação e grupos de WhatsApp da turma:</strong> somente
            com a sua autorização na ficha, que pode ser revogada a qualquer momento.
          </li>
          <li>
            <strong>Segurança do sistema e prevenção a fraudes:</strong> legítimo interesse (art.
            7º, IX).
          </li>
        </ul>
      </Secao>
      <Secao titulo="4. Crianças e adolescentes">
        <p>
          Dados de menores de 18 anos são tratados no melhor interesse deles (art. 14) e com
          consentimento do responsável legal, que preenche a ficha e recebe as cobranças.
        </p>
      </Secao>
      <Secao titulo="5. Com quem compartilhamos">
        <ul>
          <li>
            <strong>Provedor de hospedagem em nuvem</strong>, onde ficam o sistema e o banco de
            dados.
          </li>
          <li>
            <strong>Google Fonts:</strong> as fontes do site são carregadas dos servidores do
            Google, que recebem o seu endereço IP para entregá-las.
          </li>
          <li>
            <strong>WhatsApp:</strong> quando a equipe envia um lembrete de cobrança, a mensagem é
            aberta e enviada pelo próprio WhatsApp, com nome, mês, valor e chave Pix.
          </li>
        </ul>
        <p>
          Não vendemos dados pessoais e não usamos seus dados para publicidade. Também podemos
          compartilhá-los com autoridades quando a lei exigir.
        </p>
      </Secao>
      <Secao id="cookies" titulo="6. Cookies e armazenamento no navegador">
        <ul>
          <li>
            <strong>bonsai_refresh</strong> (essencial): mantém você conectado com segurança. É
            inacessível a scripts (HttpOnly), enviado só por conexão segura e apenas para as rotas
            de login. Expira em até 30 dias ou quando você sai.
          </li>
          <li>
            <strong>Armazenamento local:</strong> guardamos no seu navegador a sua resposta a este
            aviso de cookies e, para a equipe, a última turma escolhida na chamada.
          </li>
        </ul>
        <p>
          Não usamos cookies de publicidade, de análise de audiência nem de rastreamento. Sem o
          cookie essencial não é possível manter a sessão; você pode apagá-lo nas configurações do
          navegador, e então precisará entrar de novo.
        </p>
      </Secao>
      <Secao titulo="7. Por quanto tempo guardamos">
        <p>
          Enquanto durar o seu vínculo com a academia e, depois disso, pelo prazo exigido pela
          legislação, como no caso dos registros financeiros e fiscais. As sessões de acesso expiram
          em até 30 dias.
        </p>
      </Secao>
      <Secao titulo="8. Seus direitos">
        <p>Pela LGPD (art. 18), você pode:</p>
        <ul>
          <li>confirmar se tratamos os seus dados e acessá-los;</li>
          <li>corrigir dados incompletos ou desatualizados;</li>
          <li>pedir anonimização, bloqueio ou eliminação de dados desnecessários;</li>
          <li>pedir a portabilidade dos seus dados;</li>
          <li>saber com quem os compartilhamos;</li>
          <li>revogar consentimentos, como o de uso de imagem.</li>
        </ul>
        <p>
          Para exercer esses direitos, entre em contato <Contato />. Você também pode reclamar à
          Autoridade Nacional de Proteção de Dados (ANPD).
        </p>
      </Secao>
      <Secao titulo="9. Segurança e alterações">
        <p>
          As medidas de proteção estão descritas na página{" "}
          <a href="/seguranca" className="text-primary-soft underline underline-offset-4">
            Segurança do Site
          </a>
          . Esta Política pode ser atualizada; a versão vigente fica sempre nesta página.
        </p>
      </Secao>
    </>
  );
}

function Seguranca() {
  return (
    <>
      <Secao titulo="Como protegemos o sistema">
        <ul>
          <li>
            <strong>Conexão criptografada (HTTPS)</strong> entre o seu aparelho e o sistema.
          </li>
          <li>
            <strong>Senhas protegidas com Argon2</strong>, um algoritmo próprio para senhas. Ninguém
            da academia consegue ver a sua senha.
          </li>
          <li>
            <strong>Sessão protegida:</strong> o acesso usa um token de curta duração, mantido só na
            memória da página, e um cookie HttpOnly que scripts não conseguem ler. Os tokens de
            sessão são guardados no banco apenas como hash.
          </li>
          <li>
            <strong>Limite de tentativas de login</strong>, contra ataques de adivinhação de senha.
          </li>
          <li>
            <strong>Permissões por perfil:</strong> aluno, professor e gestor só veem o que lhes
            cabe. A regra é aplicada no servidor, não apenas na tela.
          </li>
          <li>
            <strong>QR Code assinado e temporário:</strong> o código da carteirinha é assinado
            digitalmente e expira em cerca de 90 segundos, então uma captura de tela não serve como
            passe.
          </li>
          <li>
            <strong>Proteções do navegador:</strong> política de segurança de conteúdo (CSP),
            bloqueio de exibição do site dentro de outros sites e cabeçalhos de segurança.
          </li>
          <li>
            <strong>Fotos sem metadados:</strong> a foto de perfil é reduzida e tem a localização
            (GPS) removida antes de sair do aparelho.
          </li>
          <li>
            <strong>Registros sem segredos:</strong> senhas, tokens e cookies não são gravados nos
            logs do servidor.
          </li>
        </ul>
      </Secao>
      <Secao titulo="O que você pode fazer">
        <ul>
          <li>Use uma senha forte e que você não use em outros sites.</li>
          <li>
            Saia da conta (<strong>Sair</strong>) ao usar um aparelho compartilhado.
          </li>
          <li>
            Desconfie de mensagens que pedem a sua senha ou códigos: a academia nunca pede isso.
          </li>
          <li>Confira se o endereço do site está correto antes de digitar a senha.</li>
        </ul>
      </Secao>
      <Secao titulo="Encontrou um problema?">
        <p>
          Se você suspeitar de acesso indevido à sua conta ou encontrar uma falha de segurança,
          entre em contato <Contato />. Não teste a falha em contas de outras pessoas.
        </p>
      </Secao>
    </>
  );
}

const CONTEUDO: Record<RotaLegal, () => ReactNode> = {
  "/termos": Termos,
  "/privacidade": Privacidade,
  "/seguranca": Seguranca,
};

export default function DocumentoLegal({ rota }: { rota: RotaLegal }) {
  const titulo = DOCUMENTOS_LEGAIS[rota];
  const Conteudo = CONTEUDO[rota];
  useEffect(() => {
    document.title = `${titulo} · Jiu Jitsu Escola`;
    // Âncora (#cookies) depois do conteúdo montado: o carregamento lazy perde o salto nativo.
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [titulo]);
  return (
    <div className="min-h-dvh bg-background text-text-main">
      <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <Logo variant="compact" />
          <a
            href="/"
            className="inline-flex min-h-10 shrink-0 items-center whitespace-nowrap gap-1.5 rounded-full border border-border-strong px-4 text-sm font-semibold text-text-main transition hover:bg-surface-raised focus-visible:outline-primary"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Voltar<span className="max-[400px]:sr-only"> ao login</span>
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 pt-10 pb-16 sm:px-8">
        <p className="text-xs font-bold tracking-[0.28em] text-primary-soft uppercase">
          Documentos legais
        </p>
        <h1 className="mt-2 font-display text-[clamp(2.2rem,9vw,3.5rem)] leading-[0.95] font-black tracking-tight text-balance uppercase italic">
          {titulo}
        </h1>
        <p className="mt-3 text-sm text-text-muted">Última atualização: {VERSAO}</p>
        <div className="mt-8 grid gap-7">
          <Conteudo />
        </div>
        <LinksLegais className="mt-14 border-t border-border pt-6" />
      </main>
    </div>
  );
}
