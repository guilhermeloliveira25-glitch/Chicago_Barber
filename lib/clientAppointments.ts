import { supabase } from "@/lib/supabase";

// Agendamento futuro do próprio cliente (usado no card da home)
export type UpcomingItem = {
  id: string;
  date: string; // YYYY-MM-DD
  start: string; // HH:MM
  end: string; // HH:MM
  durationMinutes: number;
  price: number;
  cancelled: boolean;
  canChange: boolean; // ainda dá para cancelar/remarcar (prazo mínimo)
  services: string[];
};

// Mensagens das funções do banco (cancel_my_appointment / reschedule_my_appointment)
const ERROR_TEXT: Record<string, string> = {
  not_authenticated: "Sua sessão expirou. Entre novamente.",
  not_found: "Não encontramos esse agendamento.",
  not_active: "Esse agendamento não está mais ativo.",
  too_late: "O prazo para alterar já passou. Fale com a barbearia.",
  invalid_date: "A data escolhida não é válida.",
  closed_day: "Não abrimos aos domingos.",
  invalid_time: "O atendimento não cabe nesse horário (funcionamos das 9h às 19h).",
  past: "Esse horário já passou.",
  slot_taken: "Esse horário acabou de ser ocupado. Escolha outro.",
  invalid_request: "Dados incompletos. Tente novamente.",
};

function friendlyError(message: string | undefined): string {
  return ERROR_TEXT[(message ?? "").trim()] ?? "Não foi possível concluir. Tente novamente.";
}

// Devolve null se deu certo, ou o texto do erro
export async function cancelMyAppointment(id: string): Promise<string | null> {
  const { error } = await supabase.rpc("cancel_my_appointment", { p_id: id });
  return error ? friendlyError(error.message) : null;
}

export async function rescheduleMyAppointment(
  id: string,
  date: string,
  time: string,
): Promise<string | null> {
  const { error } = await supabase.rpc("reschedule_my_appointment", {
    p_id: id,
    p_date: date,
    p_start: `${time}:00`,
  });

  return error ? friendlyError(error.message) : null;
}

// Intervalos ocupados do dia, sem contar o próprio agendamento
export async function fetchBusy(
  date: string,
  excludeId: string,
): Promise<{ start: string; end: string }[]> {
  const { data, error } = await supabase.rpc("get_busy_slots", {
    p_date: date,
    p_exclude: excludeId,
  });

  if (error || !data) {
    return [];
  }

  return (data as { starts_at: string; ends_at: string }[]).map((row) => ({
    start: row.starts_at,
    end: row.ends_at,
  }));
}
