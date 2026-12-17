# banca-fechamento-mcp

Servidor MCP local para automatizar o fechamento semanal de apostas: cruzamentos, comissão de gerência, memória (dívida/crédito acumulado) e tabelas de a receber / a pagar.

## Fluxo de uso

1. Toda semana, envie para o Claude (no chat) o print ou texto do relatório bruto com o resultado por login.
2. O Claude extrai os dados e chama `import_weekly_results` com o rótulo da semana e a lista `{ login, resultado }`.
3. Ao longo da semana, diga "fulano pagou X" ou "recebemos X do fulano" — o Claude chama `register_payment`.
4. A qualquer momento, peça o status atual (`get_status`) ou exporte para Excel (`export_week_excel`).
5. No fim da semana, feche com `close_week` — isso trava os valores, calcula a memória final e transporta para a próxima semana quem ficou devendo ou tem crédito.

Só existe uma semana **aberta** por vez. Feche a atual antes de importar a próxima.

## Regras de negócio implementadas

- **Comissão**: 30% do resultado da semana (`comissaoPct` configurável, `comissaoOverride` para ajustes manuais pontuais).
- **Memória**: saldo acumulado = memória anterior + ganho da semana. Se negativo, nada é pago e a dívida carrega para a próxima semana; se positivo, paga tudo e zera.
- **Divisão da comissão**: configurável via `set_socios` (padrão: Alvaro 2 partes, Douglas 1 parte).
- **Cruzamentos**: grupos fixos de logins que são tratados como uma única entidade nas tabelas de a receber/a pagar. Configuráveis via `set_cruzamento_groups` (seed inicial: Dinho/Antonio, Jarlan/Lucio, Calvin/Abraão/Julio).
- **A receber / a pagar**: resultado positivo de um login (ou grupo) vira "a receber"; negativo vira "a pagar". Pagamentos parciais reduzem a falta; o que sobra ao fechar a semana vira crédito ou saldo devedor para a próxima.

## Ferramentas MCP

- `import_weekly_results` — importa o fechamento bruto da semana.
- `register_payment` — registra pagamento/recebimento parcial.
- `get_status` — mostra o fechamento atual.
- `close_week` — fecha a semana e transporta saldos.
- `list_weeks` — histórico de semanas.
- `get_login_history` — histórico de um login específico.
- `list_cruzamento_groups` / `set_cruzamento_groups` — configuração dos grupos.
- `set_socios` — configuração da divisão de comissão.
- `get_memoria_atual` — saldo de memória corrente.
- `export_week_excel` — gera `.xlsx` no formato da planilha original.

## Desenvolvimento

```bash
npm install
npm run build   # compila src/ -> dist/
npm run dev     # roda direto via tsx, sem build
```

Dados ficam em `data/banca.db` (SQLite, ignorado pelo git).

## Registro no Claude Code

Já registrado em escopo de usuário:

```bash
claude mcp add banca-fechamento --scope user -- node /Users/douglaspinto/banca-fechamento-mcp/dist/server.js
```

Depois de alterar o código, rode `npm run build` novamente — o Claude Code precisa de uma sessão nova para pegar o binário atualizado.
