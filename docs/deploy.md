# Deploy no Coolify

São dois recursos separados no Coolify, os dois com o build pack **Docker Compose**
e o mesmo repositório:

| Recurso | Arquivo | Acesso |
|---|---|---|
| Demonstração | `docker-compose.yml` | público, pelo domínio do serviço `web` |
| Conta pessoal | `docker-compose.pessoal.yml` | só pela sua rede Tailscale ([abaixo](#conta-pessoal-só-pela-rede-tailscale)) |

Eles não compartilham volume, variáveis nem rede: um problema na demo não chega aos
seus dados.

## Demonstração: primeiro deploy

1. No Coolify: **New Resource → (repositório) → Build Pack: Docker Compose**, com o
   arquivo `docker-compose.yml`.
2. Em **Environment Variables**, cadastre `DEMO_CLIENT_ID`, `DEMO_CLIENT_SECRET` e
   `DEMO_ITEM_IDS` (veja [configuracao.md](configuracao.md)). **Não** cadastre `PLUGGY_*`.
3. Defina o domínio **somente no serviço `web`**, por exemplo
   `https://financas.seudominio.com`. O Coolify emite o certificado HTTPS.
4. Clique em **Deploy**. A `api` cria o banco e o `sync` baixa os dados da demo.

Para conferir:

- `https://seu-dominio/` abre direto o painel da demonstração, com a faixa amarela no topo.
- `https://seu-dominio/api/config` responde apenas o perfil `demo`.
- Nos logs do serviço `sync` aparece `demo | Pluggy Bank (UPDATED): N transações`.

## Atualizando da versão multiusuário

Nas variáveis do Coolify, apague as que não são mais usadas: `SECRET_KEY`,
`ENCRYPTION_KEY`, `ALLOW_SIGNUP` e `SESSION_COOKIE_SECURE`. Se ficarem, são
ignoradas, mas é melhor não guardar segredos sem uso.

Na primeira subida, o banco é migrado automaticamente para a versão 2. As contas de
usuário e os dados antigos são apagados (eram cache) e o sync baixa a demo de novo.

## Operação

**Logs**: pela interface do Coolify, em cada serviço. O `sync` registra cada rodada
e os erros por conexão.

**Sincronizar já**: no terminal do serviço `sync`, rode `python -m financas.sync`.

**Backup**: a demo só tem dados fictícios, que voltam sozinhos com o sync. A conta
pessoal precisa de backup ([abaixo](#5-backup)).

## Testando a stack localmente

```powershell
# arquivo extra só para expor a porta localmente (não vai para o repositório)
@'
services:
  web:
    ports:
      - "18080:80"
'@ | Out-File -Encoding utf8 $env:TEMP\override.yml

docker compose -p financas-local -f docker-compose.yml -f $env:TEMP\override.yml up -d --build
# http://localhost:18080 (só a demo, como em produção). Para desmontar:
docker compose -p financas-local down -v
```

## Conta pessoal só pela rede Tailscale

Os dados reais ficam num stack próprio que **não tem domínio nem porta aberta** na
VPS. O serviço `tailscale` do compose entra na sua rede Tailscale (tailnet) como uma
máquina e publica o app em `https://<TS_HOSTNAME>.<sua-tailnet>.ts.net`, alcançável
só pelos seus aparelhos com o Tailscale ligado. A conexão é criptografada pelo
WireGuard e o certificado HTTPS é emitido pelo próprio Tailscale.

Duas travas, uma independente da outra:

1. **Rede**: fora da tailnet, o endereço nem existe. As regras de acesso da tailnet
   liberam só a porta 443 do app, e o app não consegue abrir conexão com os seus aparelhos.
2. **Aplicação**: o `tailscale serve` informa à api quem fez cada requisição
   (`Tailscale-User-Login`), e ela responde 403 a quem não estiver em
   `ALLOWED_TAILSCALE_USERS`.

### 1. Tailscale (uma vez)

1. Crie a conta em [tailscale.com](https://tailscale.com) entrando com o seu Google.
   A segurança da tailnet passa a ser a da sua conta Google: deixe a verificação em
   duas etapas ativa, de preferência com chave de acesso.
2. Instale o Tailscale no celular e no notebook e entre com a mesma conta.
3. No painel, em **DNS**: deixe o **MagicDNS** ligado e ative **HTTPS Certificates**.
   Os nomes com certificado ficam em registros públicos de certificados (Certificate
   Transparency). Por isso, use um nome neutro em `TS_HOSTNAME` (não "financas") e,
   se quiser, troque o nome da tailnet por um aleatório (**DNS → Rename tailnet**).
   Ninguém acessa o app por saber o nome, mas não há por que anunciá-lo.
4. Em **Access controls**, troque a política padrão (que libera tudo para todos) por:
   ```json
   {
     "tagOwners": { "tag:financas": ["autogroup:admin"] },
     "grants": [
       { "src": ["autogroup:member"], "dst": ["autogroup:self"], "ip": ["*"] },
       { "src": ["autogroup:member"], "dst": ["tag:financas"], "ip": ["tcp:443"] }
     ]
   }
   ```
   A primeira regra mantém seus aparelhos se falando. A segunda libera só o HTTPS do
   app. Como nenhuma regra parte de `tag:financas`, o servidor não alcança os seus
   aparelhos.
5. Em **Settings → Keys → Generate auth key**: chave **não reutilizável**,
   **pré-aprovada**, com a tag `tag:financas` e validade curta (1 dia). Ela só é usada
   no primeiro login. Nós com tag não expiram.

### 2. Recurso no Coolify

1. **New Resource → (repositório) → Build Pack: Docker Compose**, com o arquivo
   `/docker-compose.pessoal.yml`.
2. **Não defina domínio** em nenhum serviço.
3. Em **Environment Variables**:

   | Variável | Valor |
   |---|---|
   | `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET`, `PLUGGY_ITEM_IDS` | os do seu `.env` |
   | `ALLOWED_TAILSCALE_USERS` | o e-mail da sua conta Tailscale (vírgula para mais de um) |
   | `TS_AUTHKEY` | a chave do passo 1.5 |
   | `TS_HOSTNAME` | o nome neutro escolhido (ex.: `casa`) |

4. **Deploy**. Nos logs do serviço `tailscale` deve aparecer o login, e no painel do
   Tailscale, a máquina com a tag `tag:financas`.
5. Depois do primeiro login, **apague `TS_AUTHKEY`** do Coolify: o estado do nó fica
   no volume `tailscale-state`.

### 3. Levar o banco local

O banco local tem o que não volta com o sync: o histórico do patrimônio
(`snapshots`), as regras de categoria, as categorias escolhidas à mão e as marcações
de extraordinário.

1. No seu computador, pare o `flask run` e o sync, e gere uma cópia consistente:
   ```powershell
   .venv\Scripts\python -m financas.backup $env:TEMP\financas-subir.db
   scp $env:TEMP\financas-subir.db root@IP-DA-VPS:/root/
   Remove-Item $env:TEMP\financas-subir.db
   ```
2. No Coolify, **pare** o recurso da conta pessoal (Stop).
3. Na VPS, por SSH, ache o volume e troque o banco:
   ```bash
   docker volume ls | grep financas-pessoal-data      # nome completo do volume
   docker run --rm -v NOME-DO-VOLUME:/data -v /root:/src alpine sh -c \
     'rm -f /data/financas.db-wal /data/financas.db-shm && cp /src/financas-subir.db /data/financas.db && chown 1000:1000 /data/financas.db'
   shred -u /root/financas-subir.db
   ```
4. **Inicie** o recurso de novo. A api migra o banco se o schema tiver mudado, e o
   sync segue de onde a cópia parou.

A partir daí, **o servidor é a cópia principal**. Regras, categorias e marcações
feitas no banco local não vão para lá (e vice-versa). Para desenvolver, use a demo ou
uma cópia baixada do servidor.

### 4. Conferir

- Num aparelho da tailnet: `https://<TS_HOSTNAME>.<sua-tailnet>.ts.net` abre o painel
  com os seus dados, sem a faixa da demonstração.
- Com o Tailscale desligado, o endereço não abre.
- Nos logs do `sync` aparece `pessoal | <banco> (UPDATED): N transações`.

### 5. Backup

Agora o banco tem dados que não voltam. Em **Scheduled Tasks** do recurso, crie uma
tarefa no serviço `sync` com o comando `python -m financas.backup` e a frequência
`0 4 * * *`. Ela grava a cópia do dia em `/app/data/backups` e guarda as 14 mais
novas. Isso protege contra uma migração ou edição errada, mas fica no mesmo disco:
de tempos em tempos, baixe uma cópia para fora da VPS.

### Reforços recomendados

Quem administra o servidor consegue ler o banco e as credenciais. Proteja esses acessos:

- Verificação em duas etapas no Google, Hostinger, Coolify e GitHub.
- SSH só com chave (`PasswordAuthentication no`) e firewall da VPS liberando só o necessário.
- Nunca ative o **Funnel** do Tailscale para este nó: ele publicaria o app na internet.
- Opcional: instalar o Tailscale também na VPS e deixar o SSH e o painel do Coolify
  acessíveis só pela tailnet.
