# Konta — SaaS de Gestão de Vendas

Aplicação web responsiva para controle de faturamento: cadastro de itens, registro de vendas com um clique (em qualquer quantidade), gráfico de colunas do faturamento, controle de despesas, meta mensal e exportação de relatórios — tudo com 4 paletas de cores à escolha do usuário.

## Estrutura de arquivos

```
/
├── vendas.html        → página pública de vendas (landing page) — para divulgar no Instagram etc.
├── index.html        → tela de login / criação de conta
├── inicio.html        → página inicial (resumo do usuário)
├── faturamento.html   → gráfico de colunas + venda rápida + meta + exportar CSV
├── itens.html         → cadastro de itens (descrição, custo, preço)
├── despesas.html      → custos fixos/gerais e lucro líquido do mês
├── previsao.html      → fluxo de caixa e ranking de produtos (recursos PRO)
└── assets/
    ├── style.css       → estilos, design tokens e as 4 paletas de tema
    ├── app.js          → lógica, dados (localStorage), autenticação e temas
    └── logo.png        → logo do Konta
```

## Divulgação: landing page vs. tela de login

Para divulgar o Konta no Instagram e redes sociais, use o link da **`vendas.html`** — é a página pública, feita para convencer quem ainda não conhece o produto, com explicação do problema, recursos, preço e perguntas frequentes. Todos os botões dela já levam direto para a tela de criação de conta.

A **`index.html`** é a tela de login/cadastro em si — é onde a pessoa já decidida cria a conta ou entra. Ela não foi feita para ranquear ou converter visitante frio, então não é o link ideal para divulgar.

Fluxo completo: **Instagram → `vendas.html` → cria conta (7 dias grátis) → usa o app → quando quiser, assina dentro do app** (o pagamento sempre acontece de dentro da aplicação, depois que a pessoa já está usando — veja a seção "Sobre o pagamento" abaixo).

## Como funciona o acesso

Não existe mais uma conta administradora fixa com senha gravada no código — isso foi removido por segurança, já que qualquer pessoa que veja o código-fonte do site (algo bem fácil de fazer em qualquer site público) conseguiria ler essa senha. Toda conta, incluindo a sua, é criada normalmente pela tela "Criar conta".

- **Todas as contas** (incluindo a sua, se você quiser usar o site no dia a dia) seguem o mesmo fluxo:
  1. **7 dias de teste grátis** com tudo liberado (itens ilimitados, vendas ilimitadas).
  2. Depois do trial, a conta cai automaticamente para o **plano grátis permanente**, limitado a **1 item cadastrado** (constante `FREE_ITEM_LIMIT` em `assets/app.js`). A pessoa nunca fica 100% bloqueada — continua podendo vender, ver relatórios e usar o item que já tem.
  3. Ao "assinar" (pagamento simulado por enquanto — veja a seção abaixo), o limite de itens é removido.

- Se o login falhar (e-mail ou senha errados), uma mensagem de erro aparece na tela com destaque visual nos campos.

## Funcionalidades extras incluídas

- **Animações em pontos-chave:** confete ao bater a meta de faturamento do mês, número do faturamento contando suavemente em vez de saltar, flash verde ao registrar uma venda, leve "tremida" quando o login falha, abertura suave de modais e menus (tema, foto de perfil), e flash vermelho antes de remover um item ou despesa da lista. As animações respeitam a preferência do sistema "reduzir movimento" (`prefers-reduced-motion`), então desaparecem automaticamente para quem ativou essa opção de acessibilidade.

- **Seletor de tema:** 4 paletas de cor (Esmeralda, Azul, Roxo, Âmbar), acessível pelo botão "Tema" na barra lateral. A escolha é salva no navegador e persiste entre sessões.
- **Gráfico de colunas:** evolução do faturamento por dia (7/14/30 dias), com tooltip ao passar o mouse.
- **Mini barra de faturamento por item:** cada card de venda mostra quanto aquele item já gerou no total, comparado visualmente com os demais.
- **Desconto em qualquer venda:** botão "Aplicar desconto" em cada item, com valor em **R$ fixo** ou em **%**. Funciona em vendas à vista, com data futura, parceladas e em assinaturas.
- **Venda parcelada com controle total do cliente:** ao escolher "Parcelado", você define o valor total a parcelar (pode dar desconto direto aí também), quantas parcelas, e pode editar livremente a data e o valor de cada parcela individual antes de confirmar.
- **Assinatura mensal recorrente:** ao escolher "Assinatura", você define o valor da mensalidade e o dia da cobrança. A partir daí, uma nova cobrança é lançada automaticamente todo mês nesse dia — mesmo que o usuário não abra o site por vários meses, ao entrar de novo o sistema gera todas as cobranças que ficaram pendentes desde a última visita. Assinaturas podem ser canceladas a qualquer momento (consulte a constante `getSubscriptions`/`cancelSubscription` em `assets/app.js` se quiser construir uma tela de gestão dedicada).
- **Data de recebimento por venda:** escolha se o dinheiro cai **hoje** ou em uma **data futura**. O faturamento, o lucro e o gráfico só contam o valor na data em que ele de fato cai (regime de caixa). O card "A receber" mostra o que ainda não caiu.
- **Previsão de fluxo de caixa** *(recurso PRO)*: página dedicada mostrando quanto dinheiro vai cair nos próximos 30 dias, dia a dia, somando vendas futuras, parcelas e assinaturas já registradas.
- **Ranking de produtos** *(recurso PRO)*: mostra os 5 produtos mais lucrativos e os 5 mais vendidos lado a lado — e avisa quando o produto mais vendido não é o mais lucrativo.
- **Despesas:** página para registrar custos fixos do negócio (aluguel, contas, etc.) e ver o lucro líquido real do mês.
- **Despesas fixas ou variáveis:** ao cadastrar uma despesa, você escolhe o tipo:
  - **Fixa** (ex: aluguel) — você define o valor e o dia do mês em que ela é cobrada; a partir daí, o sistema lança automaticamente a mesma despesa todo mês nesse dia, mesmo que você não acesse o site por um tempo (ao entrar de novo, ele recupera os lançamentos que ficaram pendentes). Pode ser cancelada a qualquer momento — os lançamentos já feitos continuam no histórico.
  - **Variável** (ex: compra de matéria-prima) — um lançamento único daquele mês, com o nome e valor que você definir; no mês seguinte você lança de novo manualmente, com o valor que for.
- **Meta de faturamento mensal:** defina uma meta em R$ e acompanhe uma barra de progresso na página de Faturamento.
- **Exportar CSV:** baixa o histórico de vendas em planilha (inclui data da venda e data de recebimento separadas).
- **Exportar PDF:** gera um relatório em PDF com resumo, gráfico de colunas e tabela de vendas. Requer conexão com a internet (carrega a biblioteca jsPDF de um CDN).
- **Alerta de margem baixa:** ao vender um item com margem de lucro menor que 15%, aparece um aviso.
- **Venda em quantidade:** cada item tem um seletor (+/-) para vender várias unidades de uma vez, com o total calculado em tempo real.

## Animações

Para reforçar os momentos mais importantes sem virar excesso de efeitos, o app tem animações pontuais:

- **Contagem numérica:** os valores de faturamento (sidebar e cards da página de Faturamento) sobem progressivamente até o novo valor em vez de trocar de repente — fica mais claro que "o dinheiro está entrando".
- **Confete ao bater a meta:** quando o faturamento do mês atinge a meta definida, uma pequena celebração com confete acontece uma única vez (não repete a cada recarregamento).
- **Entrada suave dos cards:** ao abrir qualquer página, os cards aparecem com um leve fade + deslizamento, em sequência.
- **Transição no login:** ao entrar com sucesso, o botão mostra "Tudo certo!" com um check antes da tela desaparecer suavemente para o dashboard.
- Todas as animações respeitam a preferência do sistema "reduzir movimento" (`prefers-reduced-motion`) — quem ativa essa opção no sistema operacional não vê nenhuma delas.

*Os recursos marcados como "PRO" (Previsão e Ranking) ficam disponíveis durante o teste grátis e no plano pago; no plano grátis aparecem borrados com um botão de assinar por cima.*

## Sobre o pagamento (Cakto)

O app está preparado para usar a **Cakto** como meio de pagamento. Hoje, como o produto ainda não foi criado na Cakto, o botão "Assinar agora" funciona em **modo simulação** — libera o plano pago só no navegador, sem cobrança real, apenas para testes.

### Como ativar o pagamento real

1. Crie uma conta em [app.cakto.com.br](https://app.cakto.com.br) e cadastre um produto recorrente (assinatura mensal) de R$24,90.
2. Copie o link de checkout do produto (algo como `https://pay.cakto.com.br/xxxxxxx`).
3. Abra `assets/app.js`, procure pela constante `CAKTO_CHECKOUT_URL` (perto do topo do arquivo) e cole o link entre as aspas:
   ```js
   const CAKTO_CHECKOUT_URL = 'https://pay.cakto.com.br/xxxxxxx';
   ```
4. Salve e publique. O botão "Assinar agora" passa a abrir o checkout real da Cakto numa nova aba.

**Importante — isso ainda não é o fim da integração.** Colar o link faz a pessoa conseguir *pagar*, mas o app não fica sabendo automaticamente que o pagamento foi aprovado, porque essa informação chega via **Webhook** — um aviso que a Cakto envia para um endereço do seu sistema sempre que uma venda acontece. Receber esse aviso e liberar o plano pago de fato no banco de dados exige um pequeno backend (não dá para isso rodar só no GitHub Pages). Esse é o próximo passo da evolução do projeto — avise quando estiver com o produto criado na Cakto que te ajudo a configurar essa parte.

## Sobre o armazenamento de dados

Os dados (usuários, itens, vendas, despesas, metas, tema) são salvos no `localStorage` do navegador — ficam gravados no aparelho/navegador de cada pessoa, não em um servidor central. Isso é ótimo para validar o produto, mas para múltiplos dispositivos por usuário e para a integração de pagamento funcionar de forma automática e segura, o próximo passo é conectar a um banco de dados na nuvem (ex: Supabase).

**Importante:** o site precisa ser acessado via `http://` ou `https://` (servidor local ou GitHub Pages) para funcionar — abrir o arquivo `index.html` direto com duplo clique (`file://`) impede o `localStorage` de funcionar corretamente em vários navegadores, e o login parece "não fazer nada".

**Se você atualizar os arquivos e o site continuar parecendo igual:** seu navegador provavelmente guardou uma cópia antiga em cache. Force um recarregamento completo com `Ctrl+Shift+R` (Windows/Linux) ou `Cmd+Shift+R` (Mac), ou teste numa aba anônima/privada para confirmar. **Atenção:** uma aba anônima é um ambiente isolado e começa zerada — ela serve só para testar se há cache, não é onde seus dados salvos aparecem. Seus dados reais continuam na aba normal do navegador que você usa no dia a dia.

## Como publicar no GitHub Pages

1. Crie um repositório novo no GitHub.
2. Faça upload de todos os arquivos desta pasta (mantendo a estrutura, incluindo `assets`).
3. No repositório, vá em **Settings → Pages**.
4. Em "Source", selecione a branch (geralmente `main`) e a pasta raiz (`/`).
5. Salve. Em alguns minutos o GitHub gera uma URL `https://seu-usuario.github.io/nome-do-repositorio/`.

## Personalização rápida

- **Nome do produto:** procure por "Konta" nos arquivos `.html` e em `assets/app.js`.
- **Logo:** arquivo `assets/logo.png` (também usado como favicon nos tamanhos `favicon-32.png` e `favicon-192.png`). Para trocar, basta substituir esses arquivos por outros do mesmo nome.
- **Foto de perfil:** cada usuário pode trocar a própria foto clicando no avatar circular no rodapé da barra lateral. A imagem é redimensionada automaticamente e guardada no navegador junto com os outros dados do usuário.
- **Cores de cada tema:** bloco `:root[data-theme="..."]` no topo de `assets/style.css`.
- **Preço do plano:** valor "R$ 24,90" dentro de `ensureUpgradeModal()` em `assets/app.js`.
- **Dias de teste grátis:** constante `TRIAL_DAYS` em `assets/app.js`.
- **Limite de itens no plano grátis:** constante `FREE_ITEM_LIMIT` em `assets/app.js`.
- **Limite de margem para o alerta:** valor `15` dentro de `handleSale` em `faturamento.html`.

# konta
# konta
