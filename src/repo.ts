import { db } from "./db.js";
import { computeWeekBase, applyPayments, carryForward, round2 } from "./engine.js";
import type { LoginResultInput, Socio, CarryIn, WeekComputation, PaymentRecord } from "./types.js";

function getCruzamentoGroupByLogin(): Map<string, string> {
  const rows = db.prepare("SELECT login, cruzamento_group FROM logins WHERE cruzamento_group IS NOT NULL").all() as {
    login: string;
    cruzamento_group: string;
  }[];
  return new Map(rows.map((r) => [r.login.toUpperCase(), r.cruzamento_group]));
}

function getSocios(): Socio[] {
  return db.prepare("SELECT nome, partes FROM socios ORDER BY partes DESC").all() as Socio[];
}

function getMemoriaAtual(): number {
  const row = db.prepare("SELECT value FROM state WHERE key = 'memoria_atual'").get() as { value: string } | undefined;
  return row ? Number(row.value) : 0;
}

function setMemoriaAtual(value: number) {
  db.prepare("UPDATE state SET value = ? WHERE key = 'memoria_atual'").run(String(value));
}

function getCarryInMap(): Map<string, CarryIn> {
  const rows = db.prepare("SELECT entity, credito, saldo_devedor FROM carry_balances").all() as {
    entity: string;
    credito: number;
    saldo_devedor: number;
  }[];
  return new Map(rows.map((r) => [r.entity, { credito: r.credito, saldoDevedor: r.saldo_devedor }]));
}

function setCarryInMap(map: Map<string, CarryIn>) {
  const del = db.prepare("DELETE FROM carry_balances");
  const ins = db.prepare("INSERT INTO carry_balances (entity, credito, saldo_devedor) VALUES (?, ?, ?)");
  const tx = db.transaction(() => {
    del.run();
    for (const [entity, c] of map.entries()) {
      ins.run(entity, c.credito, c.saldoDevedor);
    }
  });
  tx();
}

export function getOpenWeekRow(): any {
  return db.prepare("SELECT * FROM weeks WHERE status = 'open' ORDER BY id DESC LIMIT 1").get();
}

export function getWeekRowByLabel(label: string): any {
  return db.prepare("SELECT * FROM weeks WHERE label = ?").get(label);
}

export function createWeek(opts: { label: string; results: LoginResultInput[]; comissaoPct?: number; comissaoOverride?: number }) {
  const existingOpen = getOpenWeekRow();
  if (existingOpen) {
    throw new Error(
      `Já existe uma semana aberta ("${existingOpen.label}"). Feche-a com close_week antes de importar uma nova.`
    );
  }
  if (getWeekRowByLabel(opts.label)) {
    throw new Error(`Já existe uma semana com o rótulo "${opts.label}".`);
  }

  const cruzamentoGroupByLogin = getCruzamentoGroupByLogin();
  const socios = getSocios();
  const memoriaInicial = getMemoriaAtual();
  const carryIn = getCarryInMap();
  const comissaoPct = opts.comissaoPct ?? 0.3;

  const computation = computeWeekBase({
    results: opts.results,
    cruzamentoGroupByLogin,
    memoriaInicial,
    comissaoPct,
    comissaoOverride: opts.comissaoOverride,
    socios,
    carryIn,
  });

  const carrySnapshot = Object.fromEntries(carryIn.entries());

  const insertWeek = db.prepare(`
    INSERT INTO weeks (label, status, memoria_inicial, resultado_semana, comissao_pct, ganho_semana,
      comissao_override, comissao_paga, memoria_final, total_eds, carry_in_snapshot)
    VALUES (@label, 'open', @memoria_inicial, @resultado_semana, @comissao_pct, @ganho_semana,
      @comissao_override, @comissao_paga, @memoria_final, @total_eds, @carry_in_snapshot)
  `);
  const info = insertWeek.run({
    label: opts.label,
    memoria_inicial: memoriaInicial,
    resultado_semana: computation.resultadoSemana,
    comissao_pct: comissaoPct,
    ganho_semana: computation.ganhoSemana,
    comissao_override: opts.comissaoOverride ?? null,
    comissao_paga: computation.comissaoPaga,
    memoria_final: computation.memoriaFinal,
    total_eds: computation.totalEds,
    carry_in_snapshot: JSON.stringify(carrySnapshot),
  });

  const weekId = info.lastInsertRowid as number;
  const insertResult = db.prepare("INSERT INTO week_results (week_id, login, resultado) VALUES (?, ?, ?)");
  const tx = db.transaction(() => {
    for (const r of opts.results) insertResult.run(weekId, r.login.toUpperCase(), r.resultado);
  });
  tx();

  return getFullReport(opts.label);
}

export function registerPayment(opts: { entity: string; direction: "recebido" | "pago"; amount: number; note?: string; weekLabel?: string }) {
  const week = opts.weekLabel ? getWeekRowByLabel(opts.weekLabel) : getOpenWeekRow();
  if (!week) throw new Error("Nenhuma semana aberta encontrada. Importe o fechamento da semana primeiro.");
  if (week.status !== "open") throw new Error(`A semana "${week.label}" já está fechada.`);

  db.prepare("INSERT INTO payments (week_id, entity, direction, amount, note) VALUES (?, ?, ?, ?, ?)").run(
    week.id,
    opts.entity.toUpperCase(),
    opts.direction,
    round2(opts.amount),
    opts.note ?? null
  );

  return getFullReport(week.label);
}

function buildComputationFromRow(week: any): WeekComputation {
  const results = db
    .prepare("SELECT login, resultado FROM week_results WHERE week_id = ?")
    .all(week.id) as LoginResultInput[];
  const cruzamentoGroupByLogin = getCruzamentoGroupByLogin();
  const socios = getSocios();
  const carryIn = new Map<string, CarryIn>(Object.entries(JSON.parse(week.carry_in_snapshot || "{}")));

  const base = computeWeekBase({
    results,
    cruzamentoGroupByLogin,
    memoriaInicial: week.memoria_inicial,
    comissaoPct: week.comissao_pct,
    comissaoOverride: week.comissao_override ?? undefined,
    socios,
    carryIn,
  });

  const payments = db
    .prepare("SELECT entity, direction, amount FROM payments WHERE week_id = ?")
    .all(week.id) as PaymentRecord[];

  base.entidades = applyPayments(base.entidades, payments);
  return base;
}

export function getFullReport(label: string) {
  const week = getWeekRowByLabel(label);
  if (!week) throw new Error(`Semana "${label}" não encontrada.`);
  const computation = buildComputationFromRow(week);
  return { label: week.label, status: week.status, ...computation };
}

export function getOpenReport() {
  const week = getOpenWeekRow();
  if (!week) return null;
  return getFullReport(week.label);
}

export function closeWeek(label?: string) {
  const week = label ? getWeekRowByLabel(label) : getOpenWeekRow();
  if (!week) throw new Error("Nenhuma semana aberta para fechar.");
  if (week.status !== "open") throw new Error(`A semana "${week.label}" já está fechada.`);

  const computation = buildComputationFromRow(week);
  const newCarry = carryForward(computation.entidades);
  setCarryInMap(newCarry);
  setMemoriaAtual(computation.memoriaFinal);

  db.prepare("UPDATE weeks SET status = 'closed', closed_at = datetime('now') WHERE id = ?").run(week.id);

  return { label: week.label, status: "closed", ...computation, carryForward: Object.fromEntries(newCarry.entries()) };
}

export function listWeeks() {
  return db.prepare("SELECT label, status, resultado_semana, comissao_paga, memoria_final, created_at, closed_at FROM weeks ORDER BY id DESC").all();
}

export function getLoginHistory(login: string) {
  const upper = login.toUpperCase();
  const results = db
    .prepare(
      `SELECT w.label, w.status, wr.resultado
       FROM week_results wr JOIN weeks w ON w.id = wr.week_id
       WHERE wr.login = ? ORDER BY w.id DESC`
    )
    .all(upper);
  const payments = db
    .prepare(
      `SELECT w.label, p.direction, p.amount, p.note, p.created_at
       FROM payments p JOIN weeks w ON w.id = p.week_id
       WHERE p.entity = ? ORDER BY p.id DESC`
    )
    .all(upper);
  return { login: upper, results, payments };
}

export function setCruzamentoGroups(groups: { grupo: string; logins: string[] }[]) {
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM logins").run();
    db.prepare("DELETE FROM cruzamento_groups").run();
    const insertGroup = db.prepare("INSERT INTO cruzamento_groups (name) VALUES (?)");
    const insertLogin = db.prepare("INSERT INTO logins (login, cruzamento_group) VALUES (?, ?)");
    for (const g of groups) {
      insertGroup.run(g.grupo);
      for (const login of g.logins) insertLogin.run(login.toUpperCase(), g.grupo);
    }
  });
  tx();
}

export function listCruzamentoGroups() {
  const rows = db.prepare("SELECT login, cruzamento_group FROM logins WHERE cruzamento_group IS NOT NULL ORDER BY cruzamento_group").all() as {
    login: string;
    cruzamento_group: string;
  }[];
  const map = new Map<string, string[]>();
  for (const r of rows) {
    if (!map.has(r.cruzamento_group)) map.set(r.cruzamento_group, []);
    map.get(r.cruzamento_group)!.push(r.login);
  }
  return [...map.entries()].map(([grupo, logins]) => ({ grupo, logins }));
}

export function setSocios(socios: Socio[]) {
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM socios").run();
    const ins = db.prepare("INSERT INTO socios (nome, partes) VALUES (?, ?)");
    for (const s of socios) ins.run(s.nome, s.partes);
  });
  tx();
}

export function getMemoriaAtualExport() {
  return getMemoriaAtual();
}
