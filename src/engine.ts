import type {
  LoginResultInput,
  Socio,
  CruzamentoGroup,
  EntityBalance,
  CarryIn,
  WeekComputation,
  PaymentRecord,
} from "./types.js";

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function computeWeekBase(opts: {
  results: LoginResultInput[];
  cruzamentoGroupByLogin: Map<string, string>;
  memoriaInicial: number;
  comissaoPct: number;
  comissaoOverride?: number;
  socios: Socio[];
  carryIn: Map<string, CarryIn>;
}): WeekComputation {
  const { results, cruzamentoGroupByLogin, memoriaInicial, comissaoPct, comissaoOverride, socios, carryIn } = opts;

  const resultadoSemana = round2(results.reduce((acc, r) => acc + r.resultado, 0));
  const ganhoSemana = round2(resultadoSemana * comissaoPct);
  const saldoDisponivel = round2(memoriaInicial + ganhoSemana);

  let comissaoPaga: number;
  let memoriaFinal: number;
  if (comissaoOverride != null) {
    comissaoPaga = round2(comissaoOverride);
    memoriaFinal = round2(saldoDisponivel - comissaoPaga);
  } else if (saldoDisponivel > 0) {
    comissaoPaga = saldoDisponivel;
    memoriaFinal = 0;
  } else {
    comissaoPaga = 0;
    memoriaFinal = saldoDisponivel;
  }

  const totalEds = round2(resultadoSemana - comissaoPaga);

  const totalPartes = socios.reduce((acc, s) => acc + s.partes, 0) || 1;
  const valorParte = comissaoPaga / totalPartes;
  const divisao = socios.map((s) => ({ nome: s.nome, partes: s.partes, valor: round2(valorParte * s.partes) }));

  const groupMap = new Map<string, { login: string; resultado: number }[]>();
  const standalone: LoginResultInput[] = [];
  for (const r of results) {
    const group = cruzamentoGroupByLogin.get(r.login.toUpperCase());
    if (group) {
      if (!groupMap.has(group)) groupMap.set(group, []);
      groupMap.get(group)!.push({ login: r.login, resultado: r.resultado });
    } else {
      standalone.push(r);
    }
  }

  const cruzamentos: CruzamentoGroup[] = [...groupMap.entries()].map(([grupo, membros]) => ({
    grupo,
    membros,
    subtotal: round2(membros.reduce((acc, m) => acc + m.resultado, 0)),
  }));

  const entidades: EntityBalance[] = [];

  for (const c of cruzamentos) {
    entidades.push(buildEntity(c.grupo, "grupo", c.membros.map((m) => m.login), c.subtotal, carryIn.get(c.grupo)));
  }
  for (const s of standalone) {
    entidades.push(buildEntity(s.login, "login", [s.login], s.resultado, carryIn.get(s.login)));
  }

  return {
    resultadoSemana,
    comissaoPct,
    ganhoSemana,
    memoriaInicial,
    saldoDisponivel,
    comissaoPaga,
    memoriaFinal,
    totalEds,
    divisao,
    cruzamentos,
    entidades,
  };
}

function buildEntity(
  entity: string,
  kind: "login" | "grupo",
  membros: string[],
  resultadoBase: number,
  carry?: CarryIn
): EntityBalance {
  const creditoAnterior = carry?.credito ?? 0;
  const saldoDevedorAnterior = carry?.saldoDevedor ?? 0;
  const net = round2(resultadoBase + saldoDevedorAnterior - creditoAnterior);
  const aReceber = net >= 0 ? net : 0;
  const aPagar = net < 0 ? round2(-net) : 0;
  return {
    entity,
    kind,
    membros,
    resultadoBase: round2(resultadoBase),
    creditoAnterior: round2(creditoAnterior),
    saldoDevedorAnterior: round2(saldoDevedorAnterior),
    aReceber,
    recebido: 0,
    faltaReceber: aReceber,
    aPagar,
    pago: 0,
    faltaPagar: aPagar,
  };
}

export function applyPayments(entidades: EntityBalance[], payments: PaymentRecord[]): EntityBalance[] {
  const byEntity = new Map(entidades.map((e) => [e.entity, { ...e }]));
  for (const p of payments) {
    const e = byEntity.get(p.entity);
    if (!e) continue;
    if (p.direction === "recebido") {
      e.recebido = round2(e.recebido + p.amount);
      e.faltaReceber = round2(e.aReceber - e.recebido);
    } else {
      e.pago = round2(e.pago + p.amount);
      e.faltaPagar = round2(e.aPagar - e.pago);
    }
  }
  return [...byEntity.values()];
}

export function carryForward(entidades: EntityBalance[]): Map<string, CarryIn> {
  const out = new Map<string, CarryIn>();
  for (const e of entidades) {
    let credito = 0;
    let saldoDevedor = 0;
    if (e.aReceber > 0) {
      if (e.faltaReceber > 0) saldoDevedor = e.faltaReceber;
      else if (e.faltaReceber < 0) credito = round2(-e.faltaReceber);
    } else if (e.aPagar > 0) {
      if (e.faltaPagar > 0) credito = e.faltaPagar;
      else if (e.faltaPagar < 0) saldoDevedor = round2(-e.faltaPagar);
    }
    if (credito !== 0 || saldoDevedor !== 0) out.set(e.entity, { credito, saldoDevedor });
  }
  return out;
}
