import ExcelJS from "exceljs";
import type { WeekComputation } from "./types.js";

const BRL = '"R$"#,##0.00;[Red]-"R$"#,##0.00';
const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F2A44" } };
const SUBHEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2E5395" } };
const TOTAL_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFA9D18E" } };
const WHITE_BOLD: Partial<ExcelJS.Font> = { color: { argb: "FFFFFFFF" }, bold: true };

function styleHeader(cell: ExcelJS.Cell, fill: ExcelJS.Fill = HEADER_FILL) {
  cell.fill = fill;
  cell.font = WHITE_BOLD;
  cell.alignment = { horizontal: "center", vertical: "middle" };
}

function money(cell: ExcelJS.Cell, value: number) {
  cell.value = value;
  cell.numFmt = BRL;
}

export async function buildWeekWorkbook(report: WeekComputation & { label: string; status: string }): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "banca-fechamento-mcp";

  const ws = wb.addWorksheet("Fechamento", { views: [{ state: "frozen", ySplit: 2 }] });

  // FECHAMENTO block
  ws.mergeCells("A1:B1");
  ws.getCell("A1").value = "FECHAMENTO";
  styleHeader(ws.getCell("A1"));
  ws.mergeCells("A2:B2");
  ws.getCell("A2").value = report.label;
  ws.getCell("A2").alignment = { horizontal: "center" };

  ws.getCell("A3").value = "NOME";
  ws.getCell("B3").value = "RESULTADO";
  styleHeader(ws.getCell("A3"), SUBHEADER_FILL);
  styleHeader(ws.getCell("B3"), SUBHEADER_FILL);

  const sortedResults = [...report.cruzamentos.flatMap((c) => c.membros), ...report.entidades.filter((e) => e.kind === "login").map((e) => ({ login: e.entity, resultado: e.resultadoBase }))]
    .sort((a, b) => a.login.localeCompare(b.login));

  let row = 4;
  for (const r of sortedResults) {
    ws.getCell(`A${row}`).value = r.login;
    money(ws.getCell(`B${row}`), r.resultado);
    row++;
  }
  ws.getCell(`A${row}`).value = "TOTAL";
  ws.getCell(`A${row}`).font = { bold: true };
  money(ws.getCell(`B${row}`), report.resultadoSemana);
  ws.getCell(`B${row}`).font = { bold: true };
  ws.getCell(`A${row}`).fill = TOTAL_FILL;
  ws.getCell(`B${row}`).fill = TOTAL_FILL;
  row += 2;

  const resumoStart = row;
  ws.getCell(`A${row}`).value = "RESULTADO DA SEMANA";
  money(ws.getCell(`B${row}`), report.resultadoSemana);
  row++;
  ws.getCell(`A${row}`).value = "MEMÓRIA INICIAL";
  money(ws.getCell(`B${row}`), report.memoriaInicial);
  row++;
  ws.getCell(`A${row}`).value = "GANHO DA SEMANA (30%)";
  money(ws.getCell(`B${row}`), report.ganhoSemana);
  row++;
  ws.getCell(`A${row}`).value = "COMISSÃO DA GERÊNCIA";
  ws.getCell(`A${row}`).font = { bold: true };
  money(ws.getCell(`B${row}`), report.comissaoPaga);
  ws.getCell(`B${row}`).font = { bold: true };
  row++;
  ws.getCell(`A${row}`).value = "MEMÓRIA ATUALIZADA";
  ws.getCell(`A${row}`).fill = TOTAL_FILL;
  money(ws.getCell(`B${row}`), report.memoriaFinal);
  ws.getCell(`B${row}`).fill = TOTAL_FILL;
  row += 2;

  ws.mergeCells(`A${row}:B${row}`);
  ws.getCell(`A${row}`).value = "COMISSÃO DA SEMANA";
  styleHeader(ws.getCell(`A${row}`));
  row++;
  for (const d of report.divisao) {
    ws.getCell(`A${row}`).value = `${d.nome} (${d.partes} parte${d.partes > 1 ? "s" : ""})`;
    money(ws.getCell(`B${row}`), d.valor);
    row++;
  }

  ws.getColumn("A").width = 26;
  ws.getColumn("B").width = 18;

  // CRUZAMENTO blocks
  const ws2 = wb.addWorksheet("Cruzamentos");
  let col = 1;
  for (const c of report.cruzamentos) {
    const colLetterA = ws2.getColumn(col).letter;
    const colLetterB = ws2.getColumn(col + 1).letter;
    ws2.mergeCells(`${colLetterA}1:${colLetterB}1`);
    ws2.getCell(`${colLetterA}1`).value = `CRUZAMENTO ${c.grupo.toUpperCase()}`;
    styleHeader(ws2.getCell(`${colLetterA}1`));
    ws2.getCell(`${colLetterA}2`).value = "LOGIN";
    ws2.getCell(`${colLetterB}2`).value = "VALOR";
    styleHeader(ws2.getCell(`${colLetterA}2`), SUBHEADER_FILL);
    styleHeader(ws2.getCell(`${colLetterB}2`), SUBHEADER_FILL);
    let r = 3;
    for (const m of c.membros) {
      ws2.getCell(`${colLetterA}${r}`).value = m.login;
      money(ws2.getCell(`${colLetterB}${r}`), m.resultado);
      r++;
    }
    ws2.getCell(`${colLetterA}${r}`).value = "SUBTOTAL";
    ws2.getCell(`${colLetterA}${r}`).font = { bold: true };
    money(ws2.getCell(`${colLetterB}${r}`), c.subtotal);
    ws2.getColumn(col).width = 20;
    ws2.getColumn(col + 1).width = 14;
    col += 3;
  }

  // RECEBIMENTO / PAGAMENTO
  const ws3 = wb.addWorksheet("Recebimento e Pagamento");
  const headersReceb = ["LOGIN", "RESULTADO", "A RECEBER", "RECEBIDO", "FALTA RECEBER"];
  const headersPag = ["LOGIN", "RESULTADO", "A PAGAR", "PAGO", "FALTA PAGAR"];

  headersReceb.forEach((h, i) => {
    const cell = ws3.getCell(1, i + 1);
    cell.value = i === 0 ? "RECEBIMENTO" : "";
  });
  ws3.mergeCells(1, 1, 1, 5);
  ws3.getCell(1, 1).value = "RECEBIMENTO";
  styleHeader(ws3.getCell(1, 1));
  headersReceb.forEach((h, i) => {
    const cell = ws3.getCell(2, i + 1);
    cell.value = h;
    styleHeader(cell, SUBHEADER_FILL);
  });

  let rr = 3;
  let totalAReceber = 0;
  let totalRecebido = 0;
  let totalFaltaReceber = 0;
  for (const e of report.entidades.filter((e) => e.aReceber > 0 || (e.aPagar === 0 && e.resultadoBase >= 0))) {
    ws3.getCell(rr, 1).value = e.entity;
    money(ws3.getCell(rr, 2), e.resultadoBase);
    money(ws3.getCell(rr, 3), e.aReceber);
    money(ws3.getCell(rr, 4), e.recebido);
    money(ws3.getCell(rr, 5), e.faltaReceber);
    totalAReceber += e.aReceber;
    totalRecebido += e.recebido;
    totalFaltaReceber += e.faltaReceber;
    rr++;
  }
  ws3.getCell(rr, 1).value = "TOTAL";
  ws3.getCell(rr, 1).font = { bold: true };
  money(ws3.getCell(rr, 3), totalAReceber);
  money(ws3.getCell(rr, 4), totalRecebido);
  money(ws3.getCell(rr, 5), totalFaltaReceber);
  for (let c = 1; c <= 5; c++) ws3.getCell(rr, c).fill = TOTAL_FILL;

  let pagStart = rr + 2;
  ws3.mergeCells(pagStart, 1, pagStart, 5);
  ws3.getCell(pagStart, 1).value = "PAGAMENTO";
  styleHeader(ws3.getCell(pagStart, 1));
  headersPag.forEach((h, i) => {
    const cell = ws3.getCell(pagStart + 1, i + 1);
    cell.value = h;
    styleHeader(cell, SUBHEADER_FILL);
  });

  let rp = pagStart + 2;
  let totalAPagar = 0;
  let totalPago = 0;
  let totalFaltaPagar = 0;
  for (const e of report.entidades.filter((e) => e.aPagar > 0)) {
    ws3.getCell(rp, 1).value = e.entity;
    money(ws3.getCell(rp, 2), e.resultadoBase);
    money(ws3.getCell(rp, 3), e.aPagar);
    money(ws3.getCell(rp, 4), e.pago);
    money(ws3.getCell(rp, 5), e.faltaPagar);
    totalAPagar += e.aPagar;
    totalPago += e.pago;
    totalFaltaPagar += e.faltaPagar;
    rp++;
  }
  ws3.getCell(rp, 1).value = "TOTAL";
  ws3.getCell(rp, 1).font = { bold: true };
  money(ws3.getCell(rp, 3), totalAPagar);
  money(ws3.getCell(rp, 4), totalPago);
  money(ws3.getCell(rp, 5), totalFaltaPagar);
  for (let c = 1; c <= 5; c++) ws3.getCell(rp, c).fill = TOTAL_FILL;

  for (let c = 1; c <= 5; c++) ws3.getColumn(c).width = 18;

  return wb;
}
