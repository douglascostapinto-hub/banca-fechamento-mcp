import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  createWeek,
  registerPayment,
  getFullReport,
  getOpenReport,
  closeWeek,
  listWeeks,
  getLoginHistory,
  setCruzamentoGroups,
  listCruzamentoGroups,
  setSocios,
  getMemoriaAtualExport,
} from "./repo.js";
import { buildWeekWorkbook } from "./excel.js";
import type { WeekComputation } from "./types.js";

const server = new McpServer({ name: "banca-fechamento-mcp", version: "1.0.0" });

function reportToText(report: WeekComputation & { label: string; status: string }): string {
  const lines: string[] = [];
  lines.push(`FECHAMENTO — ${report.label} (${report.status})`);
  lines.push("");
  lines.push(`Resultado da semana: R$ ${report.resultadoSemana.toFixed(2)}`);
  lines.push(`Memória inicial: R$ ${report.memoriaInicial.toFixed(2)}`);
  lines.push(`Ganho da semana (${(report.comissaoPct * 100).toFixed(0)}%): R$ ${report.ganhoSemana.toFixed(2)}`);
  lines.push(`Saldo disponível: R$ ${report.saldoDisponivel.toFixed(2)}`);
  lines.push(`Comissão da gerência (paga agora): R$ ${report.comissaoPaga.toFixed(2)}`);
  lines.push(`Memória atualizada: R$ ${report.memoriaFinal.toFixed(2)}`);
  lines.push(`TOTAL EDS: R$ ${report.totalEds.toFixed(2)}`);
  lines.push("");
  lines.push("Divisão da comissão:");
  for (const d of report.divisao) {
    lines.push(`  ${d.nome} (${d.partes} parte${d.partes > 1 ? "s" : ""}): R$ ${d.valor.toFixed(2)}`);
  }
  if (report.cruzamentos.length) {
    lines.push("");
    lines.push("Cruzamentos:");
    for (const c of report.cruzamentos) {
      lines.push(`  ${c.grupo}: subtotal R$ ${c.subtotal.toFixed(2)} (${c.membros.map((m) => `${m.login}=${m.resultado.toFixed(2)}`).join(", ")})`);
    }
  }
  lines.push("");
  lines.push("A RECEBER:");
  for (const e of report.entidades.filter((e) => e.aReceber > 0)) {
    lines.push(
      `  ${e.entity}: a receber R$ ${e.aReceber.toFixed(2)} | recebido R$ ${e.recebido.toFixed(2)} | falta R$ ${e.faltaReceber.toFixed(2)}`
    );
  }
  lines.push("");
  lines.push("A PAGAR:");
  for (const e of report.entidades.filter((e) => e.aPagar > 0)) {
    lines.push(
      `  ${e.entity}: a pagar R$ ${e.aPagar.toFixed(2)} | pago R$ ${e.pago.toFixed(2)} | falta R$ ${e.faltaPagar.toFixed(2)}`
    );
  }
  return lines.join("\n");
}

server.tool(
  "import_weekly_results",
  "Importa o resultado bruto por login de uma nova semana (extraído por você do print/relatório que o usuário enviou) e calcula fechamento completo: cruzamentos, comissão de 30%, memória e tabelas de a receber/a pagar. Só pode haver uma semana aberta por vez — feche a anterior com close_week antes de importar uma nova.",
  {
    label: z.string().describe("Rótulo da semana, ex: '30/12/26 A 06/01/27'"),
    results: z
      .array(z.object({ login: z.string(), resultado: z.number() }))
      .describe("Resultado de cada login na semana (positivo = login deve para o banco, negativo = banco deve ao login)"),
    comissaoPct: z.number().min(0).max(1).optional().describe("Percentual de comissão, padrão 0.30 (30%)"),
    comissaoOverride: z
      .number()
      .optional()
      .describe("Use apenas se precisar sobrescrever manualmente o valor da comissão paga nesta semana"),
  },
  async ({ label, results, comissaoPct, comissaoOverride }) => {
    const report = createWeek({ label, results, comissaoPct, comissaoOverride });
    return { content: [{ type: "text", text: reportToText(report as any) }] };
  }
);

server.tool(
  "register_payment",
  "Registra um pagamento ou recebimento parcial/total feito durante a semana por um login ou grupo de cruzamento (ex: 'Victorcampelo pagou 5000'). Atualiza falta receber/falta pagar da semana aberta.",
  {
    entity: z.string().describe("Login ou nome do grupo de cruzamento (ex: 'VICTORCAMPELO' ou 'Dinho/Antonio')"),
    direction: z.enum(["recebido", "pago"]).describe("'recebido' quando o login pagou o banco; 'pago' quando o banco pagou o login"),
    amount: z.number().positive(),
    note: z.string().optional(),
    weekLabel: z.string().optional().describe("Rótulo da semana; padrão é a semana aberta atual"),
  },
  async ({ entity, direction, amount, note, weekLabel }) => {
    const report = registerPayment({ entity, direction, amount, note, weekLabel });
    return { content: [{ type: "text", text: reportToText(report as any) }] };
  }
);

server.tool(
  "get_status",
  "Mostra o fechamento completo da semana aberta (ou de uma semana específica pelo rótulo), com todos os totais atualizados.",
  { weekLabel: z.string().optional() },
  async ({ weekLabel }) => {
    const report = weekLabel ? getFullReport(weekLabel) : getOpenReport();
    if (!report) return { content: [{ type: "text", text: "Nenhuma semana aberta no momento." }] };
    return { content: [{ type: "text", text: reportToText(report as any) }] };
  }
);

server.tool(
  "close_week",
  "Fecha a semana aberta (ou a indicada): trava os valores, calcula a memória final e transporta crédito/saldo devedor de quem não quitou para a próxima semana.",
  { weekLabel: z.string().optional() },
  async ({ weekLabel }) => {
    const report = closeWeek(weekLabel);
    return { content: [{ type: "text", text: `Semana fechada.\n\n${reportToText(report as any)}` }] };
  }
);

server.tool("list_weeks", "Lista todas as semanas já importadas, abertas ou fechadas, com seus totais.", {}, async () => {
  const weeks = listWeeks();
  return { content: [{ type: "text", text: JSON.stringify(weeks, null, 2) }] };
});

server.tool(
  "get_login_history",
  "Histórico de resultados e pagamentos de um login específico em todas as semanas.",
  { login: z.string() },
  async ({ login }) => {
    const history = getLoginHistory(login);
    return { content: [{ type: "text", text: JSON.stringify(history, null, 2) }] };
  }
);

server.tool("list_cruzamento_groups", "Lista os grupos de cruzamento fixos e seus logins membros.", {}, async () => {
  const groups = listCruzamentoGroups();
  return { content: [{ type: "text", text: JSON.stringify(groups, null, 2) }] };
});

server.tool(
  "set_cruzamento_groups",
  "Substitui a configuração de grupos de cruzamento fixos (use quando os grupos mudarem).",
  {
    groups: z.array(z.object({ grupo: z.string(), logins: z.array(z.string()) })),
  },
  async ({ groups }) => {
    setCruzamentoGroups(groups);
    return { content: [{ type: "text", text: "Grupos de cruzamento atualizados." }] };
  }
);

server.tool(
  "set_socios",
  "Define os sócios e a quantidade de partes de cada um na divisão da comissão (padrão: Alvaro=2, Douglas=1).",
  { socios: z.array(z.object({ nome: z.string(), partes: z.number().int().positive() })) },
  async ({ socios }) => {
    setSocios(socios);
    return { content: [{ type: "text", text: "Sócios atualizados." }] };
  }
);

server.tool("get_memoria_atual", "Mostra o saldo de memória atual (dívida/crédito acumulado antes da próxima semana).", {}, async () => {
  return { content: [{ type: "text", text: `Memória atual: R$ ${getMemoriaAtualExport().toFixed(2)}` }] };
});

server.tool(
  "export_week_excel",
  "Gera um arquivo .xlsx com o fechamento da semana no mesmo formato da planilha original (fechamento, cruzamentos, recebimento e pagamento).",
  {
    weekLabel: z.string().optional().describe("Padrão: semana aberta atual"),
    outputDir: z.string().optional().describe("Pasta de destino; padrão é a área de Downloads do usuário"),
  },
  async ({ weekLabel, outputDir }) => {
    const report = weekLabel ? getFullReport(weekLabel) : getOpenReport();
    if (!report) throw new Error("Nenhuma semana aberta e nenhum weekLabel informado.");
    const wb = await buildWeekWorkbook(report as any);
    const dir = outputDir ?? path.join(os.homedir(), "Downloads");
    fs.mkdirSync(dir, { recursive: true });
    const safeLabel = report.label.replace(/[\\/:*?"<>|]/g, "-");
    const filePath = path.join(dir, `fechamento-${safeLabel}.xlsx`);
    await wb.xlsx.writeFile(filePath);
    return { content: [{ type: "text", text: `Arquivo gerado em: ${filePath}` }] };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
