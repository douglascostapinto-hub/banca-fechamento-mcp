export type LoginResultInput = { login: string; resultado: number };

export type Socio = { nome: string; partes: number };

export type CruzamentoGroup = {
  grupo: string;
  membros: { login: string; resultado: number }[];
  subtotal: number;
};

export type EntityBalance = {
  entity: string;
  kind: "login" | "grupo";
  membros: string[];
  resultadoBase: number;
  creditoAnterior: number;
  saldoDevedorAnterior: number;
  aReceber: number;
  recebido: number;
  faltaReceber: number;
  aPagar: number;
  pago: number;
  faltaPagar: number;
};

export type CarryIn = { credito: number; saldoDevedor: number };

export type WeekComputation = {
  resultadoSemana: number;
  comissaoPct: number;
  ganhoSemana: number;
  memoriaInicial: number;
  saldoDisponivel: number;
  comissaoPaga: number;
  memoriaFinal: number;
  totalEds: number;
  divisao: { nome: string; partes: number; valor: number }[];
  cruzamentos: CruzamentoGroup[];
  entidades: EntityBalance[];
};

export type PaymentRecord = {
  entity: string;
  direction: "recebido" | "pago";
  amount: number;
};
