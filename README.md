# THANOS – Atendimento (módulo vermelho) – Buss & Hackbarth

> **THANOS** é o sistema jurídico do escritório. Cada joia colorida é um módulo (roxa, azul, vermelha, laranja, verde e amarela). Este repositório traz a entrada do THANOS e o **módulo vermelho, Atendimento**; os demais aparecem no painel como "Em breve".
>
> | Endereço | O que é |
> |---|---|
> | `/` | Tela de entrada do THANOS e, depois de entrar, o painel com as seis joias (`app/static/thanos`) |
> | `/ficha/` | Módulo vermelho: fichas de atendimento |
> | `/atendimento` | Módulo vermelho: gravação e transcrição com IA |
> | `/usuarios` | Usuários e permissões (só administrador) |
>
> Para criar um novo módulo, preencha `nome`, `desc` e os links da joia correspondente na lista `MODS` de `app/static/thanos/thanos.js`.

Módulo que grava o atendimento presencial pelo microfone, transcreve a conversa, analisa os documentos anexados (CNIS, laudos, relatórios de tempo, cartas do INSS) e gera uma ficha estruturada, com referência às fontes, para revisão do advogado. O áudio é excluído quando a transcrição foi concluída e a ficha é finalizada.

## 1. Por que é um sistema separado da página de fichas atual

O sistema de fichas que já existe é uma página estática publicada no claude.ai. Ela usa o banco de dados e os anexos da própria plataforma e **não tem servidor próprio**. Quatro limitações impedem implementar este módulo lá:

- a plataforma **não concede o microfone** às páginas;
- a página **não pode chamar serviços externos**, como a API da OpenAI;
- não existe lugar seguro para guardar uma **chave de API**: no navegador ela ficaria exposta;
- não há **tarefas em segundo plano** com retentativas.

Por isso este módulo traz o próprio backend. Ele foi feito para rodar num servidor do escritório, local ou em nuvem, com HTTPS.

## 2. Arquitetura

| Camada | Implementação |
|---|---|
| Frontend | HTML/JS sem dependências (`app/static`), servido pelo backend. Captura com `getUserMedia` + `MediaRecorder` (webm/opus a 32 kbps, partes independentes de 10 min) |
| Backend | Python 3.12 · FastAPI (`app/main.py`), endpoints autenticados |
| Autenticação | Login com senha (bcrypt), sessão em cookie `HttpOnly`/`Secure`/`SameSite=Strict`, token CSRF em toda escrita |
| Autorização | Por cliente: dono do cliente, usuários com acesso concedido ou administrador. Documentos sensíveis exigem `can_view_sensitive`. Acesso negado responde 404 (não revela existência) |
| Banco | SQLAlchemy 2 + Alembic. PostgreSQL em produção; SQLite para desenvolvimento |
| Armazenamento | Disco privado, nomes internos aleatórios, conteúdo **criptografado** (Fernet/AES-128-CBC+HMAC). Download só por endpoint autenticado, sem URL pública. Áudio em diretório separado (`STORAGE_AUDIO_DIR`), para ficar fora do backup |
| Processamento | Fila persistida na tabela `jobs` (worker com compare-and-set, espera exponencial, `dedupe_key` única), sem duplicar etapas concluídas |
| IA | SDK oficial da OpenAI, somente no servidor |

Estados do atendimento: `draft`, `recording`, `uploading`, `transcribing`, `analyzing_documents`, `generating_summary`, `awaiting_review`, `finalized` e `failed`. O áudio tem estado próprio: `none`, `stored`, `audio_deletion_pending`, `deleted` e `expired`.

## 3. Uso das APIs da OpenAI (conferido na documentação em 30/10/2026)

**Transcrição** (`POST /v1/audio/transcriptions`, multipart)
- O modelo é configurável e o padrão é `gpt-4o-transcribe`.
- **Atenção:** a documentação marca `gpt-4o-transcribe` como **descontinuado, com desligamento em 26/02/2027**, e recomenda `gpt-transcribe` para novas integrações. Basta trocar `OPENAI_TRANSCRIPTION_MODEL=gpt-transcribe`.
- Idioma: o código envia `language="pt"` aos modelos antigos e `languages=["pt"]` ao `gpt-transcribe`, conforme a documentação. Nunca envia os dois.
- Limites: arquivos de até 25 MB, nos formatos mp3, mp4, mpeg, mpga, m4a, wav e webm. Por isso a gravação é dividida em partes de 10 minutos.
- **Não** são enviados timestamps (`timestamp_granularities` só vale para `whisper-1`) nem identificação de falantes (só existe no modelo `gpt-4o-transcribe-diarize`, também descontinuado). A interface avisa que não há identificação de quem fala.
- O áudio é enviado direto na requisição, sem criar arquivo na Files API.

**Análise e ficha** (`POST /v1/responses`)
- Modelo definido por `OPENAI_ANALYSIS_MODEL`, que é obrigatório e precisa aceitar texto, imagens, PDF e Structured Outputs.
- A saída usa `text.format = {type: "json_schema", strict: true}`. O JSON é **validado de novo no servidor** (`jsonschema`), e as referências são conferidas: documento, página e segmento inexistentes são removidos e listados como aviso.
- Todas as chamadas usam `store: false`. Isso não garante ausência de retenção pelo provedor, e a interface diz isso.
- **PDF com texto:** vai só o texto por página. **PDF com páginas digitalizadas:** vai o PDF em base64 (`input_file.file_data`), e a API usa texto e imagem de cada página. **JPG/PNG:** vai como `input_image`.
- Com `OPENAI_USE_FILES_API=true`, o PDF vai por `POST /v1/files` (`purpose=user_data`). O `file_id` é registrado em `provider_files` e excluído com `DELETE /v1/files/{id}` logo após o uso. Se a exclusão falhar, há nova tentativa automática.

**Proteções**
- Áudio, transcrição e documentos vão marcados como dados não confiáveis, e o modelo é instruído a ignorar instruções contidas neles.
- Os logs registram só metadados (ação, ids, tamanhos). Chaves e conteúdo nunca vão para log.

## 4. Ficha estruturada

- O schema fica em `app/schemas.py` (`FICHA_SCHEMA`). Ele traz os campos pedidos e mais `orientacoes_advogado` e `informacoes_ausentes`.
- Cada item tem `fontes[]`, e cada fonte é um de três tipos: `documento` (com `document_id`, página e trecho), `transcricao` (com segmento T001, T002…, gerado deterministicamente pelo servidor) ou `anotacao`.
- A extração de documentos segue `DOC_EXTRACTION_SCHEMA`:
  - CNIS: vínculos e indicadores;
  - documentos médicos: data, profissional, CRM, diagnósticos e CID só quando expressos, limitações e conclusão do documento;
  - relatórios de tempo;
  - documentos administrativos: NB, DER, DIB e motivo da decisão.
- Divergências entre o relato e os documentos vão para `divergencias`, com as duas fontes.
- **Cálculo determinístico:** a soma dos vínculos do CNIS é feita pelo servidor, unindo períodos sobrepostos e mostrando método, intervalos e sobreposições. Não depende do modelo.
- **Versões preservadas:** transcrição original e revisada, todos os resultados da IA (`ai_runs`, com modelo e data), ficha revisada e ficha final.
- Reprocessar cria uma nova versão da IA, mas **nunca sobrescreve** a ficha revisada. O advogado traz da IA, seção por seção, só o que quiser.

## 5. Descarte do áudio

**Regra: transcrição concluída com sucesso + ficha finalizada pelo advogado = exclusão do áudio** (`pipeline.delete_audio`).

**O que o sistema faz ao finalizar**
1. Exige confirmação expressa na interface, que avisa que não será possível ouvir de novo nem retranscrever.
2. Grava a ficha final e confirma a persistência da transcrição e da ficha antes de excluir.
3. Exclui os segmentos do armazenamento (operação idempotente) e eventuais arquivos de áudio no provedor (nesta versão não há nenhum, porque o envio é direto).
4. Registra data e resultado na auditoria, sem conservar conteúdo.
5. O navegador descarta as referências locais ao áudio. Cada parte é liberada assim que o envio é confirmado.

**Outras situações**
- **Falha na exclusão:** o estado vira `audio_deletion_pending` e o worker tenta de novo, com espera exponencial.
- **Rascunhos:** o áudio fica no máximo `TEMP_AUDIO_TTL_HOURS`. Depois disso o worker o exclui (estado `expired`) e a interface informa que não é possível transcrever.
- **Gravação não transcrita:** a finalização é bloqueada enquanto houver parte de gravação sem transcrição.

## 6. Instalação

### Desenvolvimento (SQLite)
```bash
pip install -r requirements.txt
cp .env.example .env          # preencha OPENAI_API_KEY, OPENAI_ANALYSIS_MODEL e STORAGE_ENCRYPTION_KEY
python -c "from cryptography.fernet import Fernet;print(Fernet.generate_key().decode())"   # gera a chave
alembic upgrade head
python -m app.cli create-user advogado@hackbarth.adv.br "Nome do Advogado" advogado   # pede a senha
uvicorn app.main:app --port 8000            # com RUN_WORKER_IN_PROCESS=true o worker roda junto
```
Para usar o microfone, acesse por `http://localhost:8000/atendimento` ou por **HTTPS**. O navegador bloqueia o microfone em `http` comum. Para testar sem chamar a OpenAI, defina `OPENAI_FAKE=true`.

### Produção (Docker + PostgreSQL)
```bash
cp .env.example .env    # preencher; SESSION_COOKIE_SECURE=true
POSTGRES_PASSWORD=... docker compose up -d --build
docker compose exec app python -m app.cli create-user email@... "Nome" admin
```
- Publique a porta 8000 atrás de um proxy HTTPS (Caddy ou Nginx).
- **Inclua o volume `storage` no backup e exclua o `audio_tmp`.**
- Guarde a `STORAGE_ENCRYPTION_KEY` com segurança: sem ela, os documentos não podem ser lidos.

Papéis: `admin` (tudo), `advogado` e `assistente`. Desmarque `can_view_sensitive` para quem não deve abrir documentos médicos. Para conceder acesso a um cliente, o dono do cliente usa o endpoint `POST /api/clients/{id}/access`.

## 7. Testes
```bash
python -m pytest -q tests            # 12 testes de backend (IA simulada)
node tests/e2e.js                    # navegador: precisa do servidor em OPENAI_FAKE=true e do Playwright
```

**Backend (pytest)**
- criação idempotente;
- bloqueio de outro usuário e CSRF;
- consentimento obrigatório para gravar;
- validação de anexos: extensão, MIME, assinatura, tamanho e quantidade;
- PDF textual, digitalizado, protegido por senha e corrompido;
- fluxo completo com referências e divergência;
- edição manual preservada ao reprocessar;
- exclusão do áudio, inclusive com falha e retentativa;
- ficha só com documentos;
- falha do resumo preservando as etapas anteriores;
- expiração do áudio de rascunho;
- permissão para documentos sensíveis.

**Navegador (`tests/e2e.js`, microfone simulado)**
- gravar, pausar, retomar e encerrar;
- microfone negado;
- arrastar e soltar documento e anexar pelo botão;
- anexo inválido;
- transcrever, analisar e gerar ficha;
- divergência com fontes;
- edição preservada;
- finalização com exclusão do áudio;
- bloqueio de outro usuário.

## 8. Limitações conhecidas
- Prioriza o atendimento **presencial**: o microfone não capta o áudio remoto de videoconferências.
- Sem identificação de quem fala (o modelo escolhido não oferece). As orientações do advogado são inferidas do conteúdo da conversa.
- O schema estrito não inclui datas normalizadas: datas e valores ficam **como aparecem na fonte**, por exigência do projeto.
- Integração com a página de fichas do claude.ai: a página não consegue chamar este servidor diretamente, pelo mesmo bloqueio de rede. A troca de dados precisa ser feita por exportação e importação de arquivo (JSON).
- Não testado nesta entrega: execução com PostgreSQL e Docker, e chamadas reais à OpenAI. Os testes usam SQLite e respostas simuladas.

## 9. Ficha de atendimento no servidor próprio (sem claude.ai)

A ficha de atendimento (que antes rodava só no claude.ai) agora roda neste servidor, em `/ficha/`.

- **Login:** o mesmo do sistema (e-mail e senha de cada pessoa). Sem login, a ficha manda para a tela de entrada.
- **Banco:** fichas, lixeira e base de clientes ficam nas tabelas `store_docs`/`store_versions` (PostgreSQL ou SQLite).
- **Anexos:** gravados criptografados no disco (`STORAGE_DIR`), servidos só para usuários logados.
- **IA:** resumo e leitura de documentos usam a OpenAI pelo servidor (`OPENAI_ANALYSIS_MODEL`).
- **Bibliotecas** (Word, PDF, Excel, leitura de PDF): servidas pelo próprio servidor (`app/static/ficha/vendor`), sem CDN.
- **CEP:** base local em `app/static/ficha/cep` + consulta pública ViaCEP/BrasilAPI.
- **Tramitação Inteligente:** a ficha consulta pelo servidor (somente leitura: cliente por CPF, cadastro, processos e Análises de Atividade Especial). O administrador conecta uma vez em Usuários › Tramitação Inteligente › Conectar (login OAuth do Tramitação; a chave de API não vale no conector). Os tokens ficam criptografados em `data/tramitacao.json` e são renovados sozinhos. Diagnóstico: `.venv/bin/python tools/testar_tramitacao.py`.
- Como funciona: `app/static/ficha-shim.js` atende os pedidos da ficha (`window.claude.use(...)`) com as rotas `/api/ficha/...` (`app/ficha_api.py`). O arquivo da ficha (`app/static/ficha/index.html`) é o mesmo do claude.ai.

Permissões: todos os usuários ativos leem e gravam as fichas; excluir definitivamente da lixeira e gravar a base de clientes só o administrador.

**Migração dos dados**
```bash
python -m app.cli import-ficha migracao/base_clientes_ficha.json.gz   # base de clientes (17.733)
python -m app.cli import-ficha fichas-backup-AAAA-MM-DD.json           # fichas: "Exportar backup" na ficha do claude.ai
```
A importação nunca apaga: só cria ou atualiza com a versão mais nova. A pasta `migracao/` contém dados pessoais de clientes: não compartilhe e apague depois da importação.

**Usuários**
```bash
python -m app.cli create-user email@bbh.adv.br "Nome" advogado     # admin | advogado | assistente
python -m app.cli set-password email@bbh.adv.br
python -m app.cli deactivate-user email@bbh.adv.br
python -m app.cli list-users
```

## 10. Usuários e permissões

Só o administrador cadastra pessoas e define o que cada uma acessa, na tela **Usuários** (`/usuarios`, link no topo do sistema e na lateral da ficha). A tela tem abas:

- **Pessoas:** lista com busca e filtros (situação, papel, cidade), cidade e funções no Meu Painel e bolinhas das joias que cada um abre. **Editar** abre a pessoa: dados, cidade e funções do Meu Painel (mesmo dado da aba Configurar do painel; API `GET/PATCH /painel/api/pessoas`), permissões agrupadas por joia (com "Liberar tudo/Tirar tudo"), senha e bloqueio.
- **Cadastrar:** uma pessoa (já com a cidade) ou várias de uma vez (senhas fáceis geradas).
- **Acessos por joia:** quadro pessoa × permissão de uma joia, para mudar várias pessoas de uma vez.
- **Integrações:** Tramitação Inteligente e atalho para os e-mails do INSS (bbhinss) no Meu Painel.
- **Auditoria** (abaixo).

- **Cadastrar:** nome, e-mail (é o login), papel e senha inicial (mínimo de 10 caracteres).
- **Papel:** `admin` pode tudo; `advogado` e `assistente` têm um padrão que pode ser ajustado pessoa a pessoa.
- **Permissões:** ver fichas; ver fichas de todos (sem ela, a pessoa vê só as fichas que criou ou em que é a atendente); criar e editar; excluir (mandar para a lixeira); lixeira (ver e restaurar); backup; base de clientes; usar IA; Tramitação; gravação e análise; documentos médicos.
- **Padrão do assistente:** tudo menos excluir, lixeira, backup e documentos médicos.
- **Bloquear acesso** ou **definir nova senha** desconecta a pessoa na hora, em todos os aparelhos.
- Exclusão definitiva da lixeira continua só com o administrador, e o sistema não deixa ficar sem nenhum administrador ativo.

As permissões valem no servidor (não só escondem botões): uma chamada sem permissão recebe 403. As regras estão em `app/permissions.py`.

## 11. Controle de Prazos (joia amarela)

O antigo sistema "Prazos Buss & Hackbarth" (servidor Node.js separado, com login próprio) agora é o módulo amarelo do THANOS, em `/prazos/`.

- **Mesmo login e sessão do THANOS** (com proteção CSRF). Não existe mais login ou cadastro de usuários dentro dos prazos.
- **Permissões e equipe** de cada pessoa ficam na tela **Usuários** do THANOS, no grupo "Controle de Prazos": abrir o módulo, importar planilhas, exportar Excel, definir equipe, editar e excluir prazos da outra equipe, excluir da própria, marcar como cumprido, configurações e produtividade. Padrão para advogado e assistente: abrir e exportar (como no sistema antigo). O administrador pode tudo e é o único que apaga em lote.
- **Dados** em `data/prazos/` (entra na cópia diária de `data/`): `prazos.json`, `atividade.jsonl` (produtividade) e `backup/` (cópia do dia feita antes da primeira alteração, e cópia extra antes de cada exclusão em lote).
- **Importar o arquivo do sistema antigo:** `python -m app.cli import-prazos caminho/prazos.json` (só com o módulo vazio). O `instalar_ubuntu.sh` faz isso sozinho se encontrar um `prazos.json` na pasta do sistema, em Downloads ou em Transferências.
- O leitor de planilhas (xlsx-js-style 1.2.0) é servido pelo próprio servidor, sem CDN.
- Cada pessoa pode trocar a própria senha (botão "Trocar senha" nos prazos; rota `POST /api/minha-senha`, que exige a senha atual e segue a política de senha do THANOS).
- Código: `app/prazos_api.py` (servidor) e `app/static/prazos/index.html` (tela). Testes: `tests/test_prazos.py`.

## 12. Financeiro (joia verde) – RPV Bancos

A página "RPV BANCOS" (pasta `E:\BRUNA\RPV_BANCOS`) agora é a primeira ferramenta do módulo verde, em `/financeiro/`: levantamentos de RPV do mês, pedidos ao Banco do Brasil (formulário de resgate) e à Caixa (carta de autorização), prévia da planilha da Contabilidade e pendências.

- **Como o mês chega ao THANOS:** o motor em Python continua no computador onde ficam as pastas `RPV's\<mês.ano>` (ele precisa do histórico de pastas para achar a filial). `GERAR RPV BANCOS` e `GERAR CONTABILIDADE` deixam na pasta do mês o `RPV BANCOS - MM.AAAA.zip`. Na página, "Selecionar pasta" + "Importar" grava o mês no servidor. Importar de novo o mesmo mês substitui o que estava salvo (o anterior vai para `backup/`).
- **Mesmo login do THANOS**, com CSRF. Permissões no grupo "Financeiro" da tela Usuários: abrir o RPV Bancos (ver e baixar os PDFs), importar meses, conferir e ajustar. **Fechado por padrão** para advogado e assistente: o administrador libera pessoa por pessoa.
- **Dados** em `data/financeiro/` (entra na cópia diária de `data/`): `meses/AAAA-MM.json`, `arquivos/<id>.pdf` (PDF único do BB e cartas da Caixa), `backup/` e `atividade.jsonl`. Nada vai ao GitHub e nada é enviado aos bancos.
- A página é a mesma do claude.ai; só o `web/adaptador.js` muda (grava na API do THANOS em vez do banco do claude.ai). JSZip e pdf-lib são servidos pelo próprio servidor (sem CDN).
- Código: `app/financeiro_api.py` (servidor) e `app/static/financeiro/` (tela). Testes: `tests/test_financeiro.py`.

### Financeiro – Complemento Positivo

A página "Prestação de contas" do claude.ai virou a segunda ferramenta do módulo verde, com o nome **Complemento Positivo**, em `/financeiro/complemento/`: prestações de contas e honorários por cliente e processo (não pagou, parcelado, acordo, pago), honorários mensais sobre a tutela, comprovantes (PDF ou imagem, até 20 MB), importação de planilha, relatório em PDF e Excel.

- **Permissões** no grupo "Financeiro": "Abrir o Complemento Positivo" (ver, baixar, gerar relatórios) e "Lançar no Complemento Positivo" (criar, editar, importar, excluir, anexar). **Fechadas por padrão**, separadas das do RPV Bancos.
- **Recibo de pagamento:** na prestação de contas salva, "Gerar recibo de pagamento" abre o recibo já preenchido (valor da parcela ou do saldo, processo, forma). Dá para baixar em Word (Bookman Old Style 12), imprimir e "Lançar no histórico do cliente": o recibo ganha número (0001/2026, 0002/2026…), fica no histórico da prestação e, se marcado, soma ao valor já pago. Só quem tiver a permissão "Gerar recibos de pagamento" (fechada por padrão) vê o botão.
- **Trazer os dados da página antiga:** lá, "Exportar dados (JSON)"; aqui, "Importar dados (JSON)". Quem já existe (mesmo cliente e processo) é ignorado. Os comprovantes não vêm junto: anexe de novo.
- **Dados** em `data/financeiro/complemento/` (entra na cópia diária de `data/`): `registros/<id>.json`, `anexos/`, `backup/` (cópia antes de cada alteração ou exclusão) e `atividade.jsonl`.
- Código: `app/complemento_api.py` e `app/static/financeiro/complemento.html` + `web/complemento.js` (jsPDF e SheetJS servidos daqui mesmo). Testes: `tests/test_complemento.py`.

## 13. Petições Iniciais (joia azul)

`/peticoes/` monta a petição inicial previdenciária a partir da ficha de atendimento e dos documentos da pasta do cliente. Primeira fase: benefícios por incapacidade (só auxílio-doença; auxílio-doença e/ou aposentadoria por incapacidade permanente, com auxílio-acidente subsidiário; auxílio-acidente).

- **Sem IA.** Os textos vêm dos modelos do escritório (`app/static/peticoes/modelos.js`); cada tipo de ação é um item de `tipos`, então um novo tipo (ex.: concessão de aposentadoria) entra sem mexer na tela.
- **Pasta do cliente lida no navegador** (`leitor.js`, pdf.js): decisão do INSS (NB, DER, perícia, motivo), CNIS (benefícios), laudos/exames/atestados (CIDs, data, médico, conclusão), CAT. Nada é enviado ao servidor. PDF escaneado e foto aparecem como "sem texto".
- **Word** (`docx.js`) sai do papel timbrado `timbrado.docx` (cabeçalho e rodapé da inicial modelo), em Bookman Old Style 12; dado que falta sai entre colchetes e marcado em amarelo.
- CID-10: `cid10.json` (DATASUS). Rascunhos ficam no servidor (`/api/peticoes/rascunhos`, coleção `peticoes`). Permissão "Abrir as Petições Iniciais" (aberta por padrão para advogado e assistente).

## Senha do gov.br dos clientes (criptografada)

- O campo **Senha do gov.br** da ficha é gravado criptografado no banco (`cripto:v1:...`); o navegador só recebe o texto embaralhado e a ficha mostra `••••••••`.
- O botão **Mostrar** pede a senha ao servidor (`POST /api/ficha/segredo/fichas/{id}`); vale para todos que veem a ficha e cada consulta fica na **Auditoria** ("Viu a senha do gov.br de um cliente").
- A chave fica em `~/.thanos/chave-senhas-govbr.key` (ajustável por `GOVBR_KEY_FILE`), **fora** da pasta do sistema e do backup diário. É criada sozinha na primeira vez. **Guarde uma cópia fora do servidor**: sem ela as senhas não podem ser recuperadas. Se a chave sumir e já houver senhas criptografadas, o sistema não cria outra por cima: salvar uma senha nova dá erro até a cópia ser recolocada.
- Na partida do servidor, senhas antigas em texto aberto (fichas e lixeira) são convertidas; backups importados também entram criptografados. Backups feitos antes desta versão ainda têm as senhas legíveis.

## Auditoria (tela Usuários, só o administrador)

Em `/usuarios#auditoria`: quem fez o quê, mais recentes primeiro, com filtro por módulo, pessoa, período e busca (processo, cliente). Atalhos para exclusões de prazos, trocas de equipe e de responsável, prazos cumpridos/reabertos, recibos, entradas no sistema e senhas erradas; a lista sai em CSV. Junta o que cada módulo já registra (`data/prazos/atividade.jsonl`, `data/financeiro/atividade.jsonl`, `data/financeiro/complemento/atividade.jsonl` e a tabela `audit_events`). A partir desta versão os Prazos anotam também de qual para qual equipe (ou responsável) o prazo foi trocado e o cliente. Código: `app/auditoria_api.py`; testes: `tests/test_auditoria.py`.

## Módulo ROXO – Meu Painel (`/painel/`)

Painel de cada pessoa com os casos que estão com ela, o recado de quem passou e o fluxo do escritório:

**Start** (gestão: Bruna) → **Administrativo/INSS** (Helena, Lana: Pendente, Protocolado – em análise, Com exigência, Concluído – deferido/indeferido) → deferido: **Prestação de contas**; indeferido: **Petição inicial** → **Correção** → **Protocolo judicial** → Encerrado.

- **Concluir e encaminhar** muda a etapa com um recado para quem recebe. A gestão escolhe a pessoa; quem não é gestão manda para a fila "a distribuir" (a gestão escolhe quem faz), salvo se a etapa já teve dono (reabertura/devolução): aí volta para ele.
- **Pedido de documento** vai para a **fila da cidade** do cliente; qualquer pessoa da cidade assume e marca como atendido, com resposta para quem pediu.
- **E-mails do INSS** ("o status do seu requerimento foi alterado"): colados na tela ou lidos da **caixa vinculada** (IMAP, só leitura, não marca como lida; no Gmail, senha de app com verificação em duas etapas; senha criptografada em `data/painel/email.json`). Atualizam o caso pelo protocolo; exigência abre prazo de 30 dias; sem caso, ficam em "E-mails sem caso" para ligar ou criar o caso. Busca automática opcional (thread junto com o worker).
- **Configurar** (gestão/administrador): funções de cada pessoa (gestão, recepção, atende clientes, requerimentos INSS, petições iniciais, correção, protocolo), checklist e prazo de cada etapa, cores e escala fixa dos doutores na agenda, cidades. Na primeira vez, a lista do escritório é ligada aos usuários pelo primeiro nome. As pessoas vêm dos usuários do THANOS (cadastro na tela Usuários).
- **Painel de 17/12** (substituiu o anterior, a partir do modelo aprovado pelo Dr. Pierre): abas Hoje, Agenda (por cidade, segunda a sexta, conflito de horário, escala dos doutores, lembrete de WhatsApp), Minhas tarefas, Pedidos, e para a gestão Distribuir, Fluxo, Planilha e Quadro. Checklist por etapa: só avança com o checklist completo (a gestão pode forçar). Passo automático: indeferido → Petição inicial, deferido → Prestação de contas, na fila da gestão.
- **Ligação entre as joias** (`app/painel_agenda.py`): fichas novas da joia vermelha (45 dias, sem caso) aparecem para virar caso; o caso abre o Processo Administrativo (laranja), a Petição inicial (azul, com `?ficha=` já carregada), a Ficha, os Prazos (amarela: prazos do processo do caso e os da própria pessoa aparecem no Hoje) e o Complemento Positivo (verde: "Lançar prestação de contas" cria a prestação e liga ao caso). Exigência do INSS vira tarefa na agenda de quem está com o caso. Backup no Google Agenda do modelo **não** foi implementado.
- Permissões: "Abrir o Meu Painel" (aberta para todos) e "Gestão do fluxo" (fechada; a gestão também é definida em Configurar).
- **Dados** em `data/painel/` (entra na cópia diária de `data/`): `painel.json`, `email.json`, `atividade.jsonl` (aparece na Auditoria) e `backup/`. Código: `app/painel_api.py`, `app/painel_agenda.py`, `app/static/painel/`; testes: `tests/test_painel.py`, `tests/test_painel_workflow.py`.

## Módulo LARANJA – Processo Administrativo (`/administrativo/`)

O trabalho do Administrativo (INSS) numa tela só, sobre os **mesmos casos do Meu Painel** (nada duplicado; dados em `data/painel/painel.json`).

- **Requerimentos iniciais** (Lana): A fazer → Faltam documentos → Aguardando data → Pronto para protocolo → Protocolado (exige o número do protocolo; a data do protocolo vira a DER). Quem faz requerimentos abre um requerimento direto aqui, sem esperar o Start.
- **Exigências e prazos** (Helena): cada caso pode ter vários itens em aberto no mesmo protocolo (exigência de documentos, **perícia médica**, **avaliação social**), cada um com o seu prazo final ou data marcada; o prazo do caso é o mais próximo. Item registrado à mão (sem prazo final: 30 dias corridos da ciência), vindo do e-mail do INSS ou da planilha. O caso **passa sozinho** para a primeira pessoa de "exigências". "Cumprida/Realizada" por item; sem item aberto, volta para "em análise". Prazo de cada item editável (prorrogação). Tabela por item, com filtros (vencidos, próximos 7 dias, por tipo) e **Baixar planilha (Excel)** no formato da planilha da Helena.
- **Importar planilhas de controle** (lidas no navegador; só os casos vão ao servidor): CONTROLE DE EXIGÊNCIAS (aba EXIGÊNCIAS → itens em aberto; aba CUMPRIDOS → aba "Exigências cumpridas") e PLANILHA 2026 (abas iniciais e reaberturas → requerimentos; aba exigencias repete a lista e é pulada). Reconhece a aba pelas colunas e não duplica (exigência por protocolo + primeiro nome ou CPF, e texto + prazo; requerimento por nome + espécie).
- **Em análise**, **Resultados** (deferido/indeferido seguem no Meu Painel) e **E-mails do INSS sem caso**.
- **Quem faz o quê** (gestão): pessoas de requerimentos e de exigências; na primeira vez, ligadas pelo primeiro nome (Lana, Helena).
- **Tramitação Inteligente** (conector já ligado em Usuários › Conectar Tramitação): achar o cliente pelo CPF, ver e ligar o processo administrativo dele, **criar o processo administrativo** do requerimento (número = protocolo, DER, espécie, unidade), trazer de volta a situação e os últimos e-mails do cliente e lançar o **prazo da exigência** como atividade (30 dias corridos, sem suspensão no recesso). Só chamadas fixas, montadas no servidor.
- Permissões: "Abrir o Processo Administrativo" (aberta) e "Gravar no Tramitação" (fechada; o administrador libera para a Lana e a Helena). Consultar o Tramitação usa a permissão "Tramitação Inteligente".
- Código: `app/administrativo_api.py`, `app/static/administrativo/`; testes: `tests/test_administrativo.py`.

## Chat interno (todas as telas)

Botão redondo no canto inferior direito de todas as telas do THANOS, com o número de mensagens não lidas; abre uma janela ao lado, sem sair do que se está fazendo. Só o pessoal do escritório (não é para clientes).

- Conversas: com cada pessoa, com o escritório todo, com a equipe dos Prazos (Alfa/Beta, pela equipe de cada um em Usuários) e com a cidade (cidades do Meu Painel).
- As mensagens ficam **guardadas para sempre** no banco (tabelas `chat_mensagens` e `chat_leituras`, criadas sozinhas; entram no backup com o banco). "Apagar" só esconde a mensagem das pessoas.
- Cada pessoa vê as mensagens dos últimos **30 dias** (`CHAT_DIAS_VISIVEIS` no `.env` muda o prazo). O **administrador** vê tudo e, no ícone do livro, o **histórico completo** de todas as conversas, inclusive as particulares; cada consulta dele ao histórico fica na Auditoria (sem o conteúdo).
- O Meu Painel mostra as não lidas em "Precisa de atenção". Permissão "Usar o chat interno" (aberta por padrão) em Usuários.
- Código: `app/chat_api.py`, `app/static/chat/`; o script entra em todas as páginas pela lista `SCRIPTS_GLOBAIS` de `app/main.py`.

## Assinatura eletrônica do kit (Tramitação Inteligente)

Na ficha, em "Documentos para assinatura", o botão **✍ Assinatura eletrônica** (permissão "Assinatura eletrônica",
fechada por padrão) usa o conector do Tramitação já ligado em Usuários:

1. acha o cliente no Tramitação pelo CPF (ou cadastra lá com os dados da ficha);
2. **Criar envelope (rascunho)**: cada documento marcado no kit vira um documento do editor do Tramitação (ligado ao
   cliente) e entra num envelope em rascunho, com o cliente como signatário (assinatura à mão, selfie e foto do
   documento, ajustáveis). Nada chega ao cliente nesta etapa; dá para conferir no site do Tramitação;
3. **Enviar ao cliente** (pede confirmação) manda o envelope para assinatura;
4. o THANOS confere a cada 15 minutos os envelopes pendentes; o **Meu Painel** mostra os envelopes de quem criou
   (a gestão e o administrador veem todos) e avisa quando o cliente terminou de assinar (botão "Ciente").

Os documentos vão como texto (o editor do Tramitação não aceita imagem por aqui: saem sem o logo). O envio de PDFs ao
Tramitação só funciona pelo navegador, na tela deles. Para usar os PDFs com o logo: **Baixar PDFs separados**, montar o
envelope no site do Tramitação e depois **Acompanhar envelopes do cliente** (traz os envelopes dos últimos 60 dias).
Os registros ficam em `data/assinaturas/assinaturas.json`. Código: `app/assinaturas_api.py`, `app/static/ficha-assinatura.js`.
