# AvaliaDate, por Thales Chaves

App de relacionamento onde as pessoas se avaliam com estrelas depois do date, igual no Uber.

- Cadastro e login de verdade (senha guardada com hash seguro), só para maiores de 18 anos.
- Descoberta de perfis, curtir/passar e match quando os dois curtem.
- Registro de date com o match e avaliação completa em seções recolhíveis (só a nota geral
  é obrigatória, o resto pode pular): aparência e primeira impressão (barra de beleza de
  0 a 100%, estilo, higiene e cheiro, sorriso, energia, é igual à foto), conversa e conexão
  (bom papo, carisma, humor, sabe escutar, inteligência, química, conversa fluiu, índice de
  normalidade, chato — mais estrela = mais chato —, falou só de si, falou mal do ex),
  comportamento e respeito (pontualidade, gentileza, segurança e conforto, educação à mesa,
  abriu a porta, respeitou limites, ficou no celular, gentil com quem atendeu, insistiu,
  ciúme), o date em si (possibilidade de futuro, lugar, criatividade, duração, vontade
  de repetir, recomendaria,
  chegou no horário, pagou ou dividiu, daria outro date), antes e depois (comunicação,
  confirmou, respondeu, mandou mensagem, cancelou em cima da hora) e sinais de alerta
  (bebeu demais, atrasou muito, foi grosso(a), mentiu, pressa pra ir embora, sumiu depois).
  Estrelas para qualidades, sim/não para comportamentos e fatos.
- Perfil com os destaques logo no topo — bom papo, barra de beleza, possibilidade de
  futuro e quantos dates a pessoa já deu no app — além da nota média e, por seção
  recolhível, média de cada categoria respondida e histórico de comportamentos
  (ex.: "Ficou no celular — 1 de 5 dates"; "abriu a porta" é só mais um item da seção
  de comportamento, sem destaque); sinais de alerta só aparecem quando aconteceram.
- Pet no perfil: quem tem pet pode mostrar tipo (cachorro, gato ou outro), nome e uma
  frase curta sobre ele, no cartão do Descobrir e no perfil (editável depois; quem não
  tem marca que não tem). Na avaliação tem a seção Pet: gosta de animais e como trata
  o pet em estrelas; sim/não para o pet participou do date, o pet é bonzinho e
  tranquilo, falou do pet o date inteiro, topa date com pet junto e tem alergia a pet.
  Se a pessoa avaliada não tem pet, a seção fica menor (gosta de animais, topa date
  com pet, alergia). Médias e históricos de pet aparecem no perfil como as outras seções.
- Denunciar e bloquear perfil. Só avalia quem deu match e registrou date, uma vez por date.
- App instalável grátis (PWA), sem loja: no Android aparece o botão "Instalar app"
  na tela inicial; no iPhone, Compartilhar → Adicionar à Tela de Início. Vira ícone
  na tela do celular e abre em tela cheia. O aviso é dispensável e não aparece para
  quem já abriu pelo app instalado.
- Por hora é tudo grátis. A estrutura de planos já existe no código (`PLANS` em `server.js`
  e o campo `plano` de cada usuário), pronta para a versão paga depois.
- Login que não cai à toa: além do cookie, o token de sessão fica guardado no aparelho
  (localStorage) e vai como `Authorization: Bearer`. Se a hospedagem grátis estiver
  dormindo, a tela mostra "Acordando o AvaliaDate…" e tenta de novo sozinha, sem jogar
  a pessoa pra tela de login; erro temporário de rede/servidor também não desloga.
  Só sessão vencida de verdade (401) pede login de novo. Sair invalida a sessão no
  servidor e limpa o token do aparelho.

## Tecnologia

Node.js puro, **sem nenhuma dependência** para instalar. Isso roda em praticamente
qualquer hospedagem que aceite Node.js 18 ou mais novo.

**Onde ficam os dados (importante):** em hospedagem com disco temporário — como o
plano grátis do Render — qualquer arquivo local some a cada atualização ou reinício,
e as contas somem junto. Por isso, com as variáveis do Upstash configuradas (abaixo),
o banco inteiro (usuários, sessões, matches, dates, avaliações, bloqueios e denúncias,
incluindo as fotos enviadas, guardadas dentro do banco) fica numa chave do
**Upstash Redis** (plano grátis) e sobrevive a reinícios. Sem essas variáveis, o app
usa o arquivo local `data/db.json`, que serve para rodar/testar no teu computador.

## Como rodar no teu computador

1. Instala o Node.js (versão 18 ou mais nova) de https://nodejs.org
2. Na pasta do projeto, roda:

   ```
   node server.js
   ```

3. Abre http://localhost:3000 no navegador.

Para mudar a porta: `PORT=8080 node server.js` (no Windows: `set PORT=8080 && node server.js`).

## Como instalar no celular (grátis, sem loja)

O AvaliaDate é um app instalável (PWA): a pessoa abre o link do site no celular e
instala direto, sem Play Store nem App Store e sem custo.

- **Android (Chrome):** abre o site e toca em **Instalar app** no aviso da tela
  inicial (ou no menu ⋮ do Chrome → **Instalar app** / **Adicionar à tela inicial**).
- **iPhone (Safari):** abre o site, toca em **Compartilhar** e depois em
  **Adicionar à Tela de Início**.

O AvaliaDate vira um ícone na tela do celular e abre em tela cheia, igual a um app
da loja. Para instalar, o site precisa estar em HTTPS (a hospedagem atual já está).
O service worker guarda só os arquivos da interface (página, visual, ícones) para
abrir rápido; respostas da API e dados de usuário nunca são guardados em cache.
Os arquivos da interface vão com versão no link (`?v=2`) e cache forte/imutável no
servidor, e as respostas de texto (página, visual, código e JSON da API) vão
comprimidas em gzip quando o navegador aceita. Ao mudar css/js/ícones, sobe a
versão no `index.html`, no `manifest.webmanifest` e no `sw.js` (cache `avaliadate-v2`)
ao mesmo tempo.

## Como publicar com domínio próprio

Tu precisa de duas coisas: **um domínio** (ex.: `avaliadate.com.br`, comprado num
registrador como o Registro.br) e **uma hospedagem que rode Node.js**.

Passo a passo genérico (vale para a maioria das hospedagens Node):

1. **Compra o domínio** no Registro.br (para `.com.br`) ou em outro registrador.
   O domínio é pago por ano e fica no teu nome/CPF ou CNPJ.
2. **Contrata uma hospedagem com Node.js** (existem opções brasileiras e internacionais;
   procura por "hospedagem Node.js" ou um servidor VPS pequeno). No começo, o plano
   mais simples costuma dar conta.
3. **Envia os arquivos** desta pasta para a hospedagem (pelo painel, FTP ou Git,
   conforme a hospedagem). Não precisa rodar `npm install`, porque não há dependências.
4. **Configura o comando de início** como `node server.js` e a versão do Node como 18+.
5. **Variáveis de ambiente** (no painel da hospedagem):
   - `PORT` — a maioria das hospedagens define sozinha; se não definir, usa a 3000.
   - `COOKIE_SECURE=1` — liga quando o site já estiver em HTTPS (recomendado).
   - `DATA_FILE` — opcional, caminho do arquivo do banco local, se quiser guardar fora da pasta do app.
   - `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN` — **obrigatórias em
     hospedagem com disco temporário** (ex.: Render grátis), para as contas não
     sumirem a cada atualização/reinício. Como criar grátis: entra em
     https://upstash.com, cria uma conta, cria um banco **Redis** no plano grátis
     (qualquer região perto do Brasil), abre a página do banco e copia a
     **REST URL** e o **REST TOKEN** da seção REST API. Cola os dois nas variáveis
     de ambiente da hospedagem (no Render: serviço → Environment) e faz um novo
     deploy. Nunca coloca o token no código nem no Git — só nas variáveis de ambiente.
     Opcional: `AVALIADATE_DB_KEY` muda o nome da chave do banco (padrão `avaliadate:db`).
6. **Aponta o domínio** para a hospedagem (registros DNS que a hospedagem te passa,
   geralmente um registro A ou CNAME) e espera propagar (pode levar algumas horas).
7. **Ativa o HTTPS** (certificado SSL). Quase toda hospedagem oferece grátis
   (Let's Encrypt) com um clique no painel. Com HTTPS ativo, define `COOKIE_SECURE=1`.
8. **Backup**: com o Upstash configurado, os dados vivem lá (usuários, matches, dates,
   avaliações e fotos); vale exportar/copiar a chave `avaliadate:db` de tempos em tempos.
   Sem Upstash, copia regularmente o arquivo `data/db.json`.

### Custos esperados (genérico)

- **Domínio `.com.br`**: um valor baixo, pago uma vez por ano.
- **Hospedagem Node**: mensalidade de plano básico no começo; sobe conforme o número
  de usuários cresce.
- **HTTPS**: normalmente grátis na hospedagem.
- Sem custo de licença de software: o código é teu.

Confere os preços atuais nos sites antes de contratar, porque eles mudam.

## Próximos passos para a versão paga

Quando quiser cobrar, o caminho é:

1. Definir o que continua grátis e o que vira pago (ex.: ver quem te avaliou,
   avaliações ilimitadas, destaque no Descobrir).
2. Criar conta num meio de pagamento que aceite **Pix e cartão** (ex.: Mercado Pago,
   PagSeguro, Asaas ou Stripe) e gerar as chaves de API.
3. Ligar o pagamento no servidor: criar a cobrança, receber a confirmação
   (webhook) e mudar o campo `plano` do usuário para `premium`.
4. Mostrar os recursos pagos só para quem tem `plano: "premium"`.
5. Publicar termos de uso e política de privacidade (LGPD), com regras claras
   sobre avaliações, denúncias e remoção de perfis.

Nada disso está ativo agora: o app está 100% grátis, sem cobrança.

## Estrutura dos arquivos

```
avaliadate/
  server.js        servidor e API (cadastro, login, match, dates, avaliações)
  public/
    index.html     página principal
    style.css      visual
    app.js         telas e interações
    manifest.webmanifest  dados do app instalável (nome, cores, ícones)
    sw.js          service worker (cache só da interface, nunca da API)
    icon-192.png / icon-512.png  ícones do app (estrela dourada em fundo escuro)
  data/db.json     banco local (criado ao rodar sem Upstash; não vai no Git)
  uploads/         fotos antigas em arquivo (novas ficam dentro do banco)
  package.json
  README.md
```

## Segurança (o que já tem)

- Senha guardada com hash `scrypt` + salt (nunca em texto puro).
- Sessão por cookie `HttpOnly` e/ou token Bearer guardado no aparelho (localStorage),
  com o token guardado só como hash no banco e nunca aparecendo em log nem em
  `/api/stats` (que só devolve contagens). Logout invalida a sessão apresentada.
- Limite de tentativas de login/cadastro por IP.
- Só maiores de 18 anos no cadastro.
- Avaliação só entre match com date registrado, uma por date, ninguém avalia a si mesmo.
- Denúncia e bloqueio de perfil.

Antes de abrir para muita gente, vale revisar: moderação das denúncias,
termos de uso, política de privacidade e backup do banco (chave `avaliadate:db` no
Upstash, ou `data/db.json` no modo local). Se o Upstash estiver configurado mas
inacessível na subida, o app entra no ar em modo degradado e **não grava por cima**
do banco remoto até conseguir relê-lo — assim uma falha de leitura nunca apaga as
contas existentes; ele tenta reler sozinho em segundo plano.
