# Databook do aluno

Caderno de evolução do aluno, acessado pela carteirinha ("Meu Databook") ou
pelo menu. A equipe usa o mesmo Databook na ficha do aluno e no menu
"Databook" (fila de validações, currículo e demonstrações).

## Camadas

| Camada    | O que é                                                                                                 | Quem escreve                                        |
| --------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Currículo | Técnicas por modalidade; em cada graduação a técnica é **obrigatória**, **recomendada** ou **proibida** | gestor                                              |
| Checklist | `estudando` → `dominado` (fila do professor) → `validado`                                               | aluno marca; professor valida ou devolve com recado |
| Proibidas | Alerta com as técnicas proibidas na graduação atual (base IBJJF, kimono)                                | gestor (pelo currículo)                             |
| Treinos   | Data, RPE 1–10 (Borg CR-10), duração, anotações e técnicas treinadas                                    | aluno                                               |
| Metas     | Objetivo, técnica ligada, prazo e registros de evolução (0–100%)                                        | aluno ou equipe                                     |
| Vídeos    | Execuções do aluno (com comentário do professor) e demonstrações da academia                            | aluno / equipe                                      |

**Graduação** é a cor normalizada da faixa no Jiu-Jitsu ("Faixa azul" → azul,
"Cinza e branca" → cinza) ou o nível técnico nas outras modalidades. O
currículo de uma graduação é o que o aluno precisa dominar **enquanto está
nela** para poder subir.

O currículo inicial de Jiu-Jitsu vem da migração `0013_databook.sql` e é
editável no app. As proibidas seguem a tabela de técnicas ilegais da IBJJF
para competição de kimono: **confira a edição vigente** e ajuste no app.

## Trava de graduação

Desligada por padrão: o currículo pronto não bloqueia, de um dia para o
outro, as promoções de quem ainda não tem nada validado. O gestor liga em
Databook → Currículo. Ligada:

- trocar de **faixa ou nível** exige todas as técnicas obrigatórias da
  graduação atual validadas (`409 GRADUACAO_BLOQUEADA`, com a lista);
- mudar só o **grau** continua livre;
- o gestor pode liberar uma exceção (`ignorar_trava`), que fica registrada na
  observação da graduação.

## Vídeos (bucket S3 ou Cloudflare R2)

Os vídeos não passam pela API: o navegador envia direto ao bucket por uma URL
pré-assinada de 15 minutos, presa ao tipo e ao tamanho declarados (até
100 MB; MP4, WebM ou MOV). Depois a API confere o arquivo (HEAD) e entrega
links de leitura de 1 hora. Sem o bucket configurado, o resto do Databook
funciona e o envio de vídeo responde 503.

### Configurar no Cloudflare R2

1. R2 → **Create bucket** (ex.: `bonsai-databook`). Deixe **privado** (sem
   acesso público).
2. R2 → **Manage R2 API Tokens** → token com permissão **Object Read & Write**
   restrito a esse bucket. Anote o Access Key ID e o Secret.
3. No bucket → **Settings → CORS policy**, cole (troque pela URL do app):

   ```json
   [
     {
       "AllowedOrigins": ["https://app.suaacademia.com.br"],
       "AllowedMethods": ["PUT", "GET", "HEAD"],
       "AllowedHeaders": ["content-type"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

4. No Railway (serviço da API), defina:

   ```
   S3_ENDPOINT=https://<id-da-conta>.r2.cloudflarestorage.com
   S3_REGION=auto
   S3_BUCKET=bonsai-databook
   S3_ACCESS_KEY_ID=<access key id>
   S3_SECRET_ACCESS_KEY=<secret>
   ```

   As quatro primeiras vão juntas (ou nenhuma); a API não sobe com a
   configuração pela metade. A CSP passa a liberar o bucket em `connect-src` e
   `media-src` automaticamente.

AWS S3 ou MinIO funcionam igual: `S3_ENDPOINT` com o endpoint da região
(endereçamento por caminho) e `S3_REGION` com a região do bucket.
