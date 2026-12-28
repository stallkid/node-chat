# Node Chat

## Deploy na Netlify (plano Free)

O deploy usa os arquivos estáticos em `public/`, uma Netlify Function para a API e
Netlify Blobs para compartilhar mensagens e presenças entre as instâncias. Não é
necessário configurar outro servidor nem credenciais de armazenamento.

1. Envie este repositório para o GitHub, GitLab ou Bitbucket.
2. Na Netlify, escolha **Add new site** e importe o repositório.
3. Use `public` como diretório de publicação. O arquivo `netlify.toml` já configura
   esse diretório, a pasta de Functions e o Node.js.
4. Faça o deploy. O primeiro uso de Blobs provisiona o armazenamento do site.

O chat hospedado na Netlify atualiza mensagens por polling (a cada 3 segundos),
em vez de conexões Socket.IO persistentes, que não são suportadas por Functions.
Ele mantém as 100 mensagens mais recentes de cada sala e remove presenças sem
atividade após 60 segundos. O uso está sujeito aos limites de Functions e Blobs
do plano Netlify Free.

## Executar localmente

Instale uma versão do Node.js compatível com `package.json`, instale as
dependências e execute `npm start`. O servidor Socket.IO existente continua
disponível para desenvolvimento local.
