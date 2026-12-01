"use client";

import { useEffect, useMemo, useState } from "react";
import TimeSelector from "@/components/booking/timeSelector";
import {
  getAvailableTimes,
  getMaxDateString,
  getTodayString,
  formatPrice,
} from "@/components/booking/bookingUtils";
import { longDate, timeToMinutes } from "@/lib/agenda";
import {
  cancelMyAppointment,
  fetchBusy,
  rescheduleMyAppointment,
  type UpcomingItem,
} from "@/lib/clientAppointments";

const panelClass =
  "relative max-h-[92vh] w-full max-w-lg overflow-y-auto border border-white/10 bg-[#111111] p-6 shadow-2xl";

const secondaryButton =
  "rounded-md border border-zinc-700 px-5 py-3 text-sm font-bold uppercase tracking-wide text-zinc-300 transition hover:border-[#00D1FF] hover:text-[#00D1FF] disabled:cursor-not-allowed disabled:opacity-50";

const primaryButton =
  "rounded-md bg-[#DC2626] px-5 py-3 text-sm font-extrabold uppercase tracking-wide text-white transition hover:bg-[#EF4444] disabled:cursor-not-allowed disabled:opacity-50";

// Fundo escuro + fecha com Esc ou clicando fora
function Overlay({
  titleId,
  onClose,
  children,
}: {
  titleId: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }

    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={panelClass}
      >
        <div className="absolute inset-x-0 top-0 h-1 bg-[#DC2626]" />
        {children}
      </section>
    </div>
  );
}

function Summary({ item }: { item: UpcomingItem }) {
  return (
    <div className="mt-4 border border-white/10 bg-black/30 p-4 text-sm">
      <p className="font-bold text-white">
        {longDate(item.date)} · {item.start} às {item.end}
      </p>
      <p className="mt-1 text-zinc-400">
        {item.services.length > 0 ? item.services.join(" + ") : "Atendimento"}
      </p>
      <p className="mt-1 font-bold text-[#EF4444]">{formatPrice(item.price)}</p>
    </div>
  );
}

// ---------- Cancelar ----------

export function CancelDialog({
  item,
  onClose,
  onDone,
}: {
  item: UpcomingItem;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function confirm() {
    setSaving(true);
    setError("");

    const problem = await cancelMyAppointment(item.id);

    setSaving(false);

    if (problem) {
      setError(problem);
      return;
    }

    onDone("Agendamento cancelado.");
  }

  return (
    <Overlay titleId="cancelar-titulo" onClose={onClose}>
      <h2 id="cancelar-titulo" className="mt-2 text-xl font-extrabold uppercase text-white">
        Cancelar agendamento?
      </h2>
      <p className="mt-2 text-sm text-zinc-400">
        O horário volta a ficar livre para outras pessoas. Essa ação não pode ser desfeita.
      </p>

      <Summary item={item} />

      {error && (
        <p role="alert" className="mt-4 border-l-4 border-[#DC2626] bg-black/40 p-3 text-sm text-zinc-200">
          {error}
        </p>
      )}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} disabled={saving} className={secondaryButton}>
          Manter horário
        </button>
        <button type="button" onClick={confirm} disabled={saving} className={primaryButton}>
          {saving ? "Cancelando..." : "Cancelar agendamento"}
        </button>
      </div>
    </Overlay>
  );
}

// ---------- Remarcar ----------

export function RescheduleDialog({
  item,
  onClose,
  onDone,
}: {
  item: UpcomingItem;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [busy, setBusy] = useState<{
    date: string;
    slots: { start: string; end: string }[];
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Ao escolher o dia, busca os horários ocupados (sem contar o horário atual dele)
  useEffect(() => {
    if (!date) return;

    let active = true;

    fetchBusy(date, item.id).then((slots) => {
      if (active) setBusy({ date, slots });
    });

    return () => {
      active = false;
    };
  }, [date, item.id]);

  // Horários que cabem no expediente; hoje, só os que ainda não passaram
  const availableTimes = useMemo(() => {
    const times = getAvailableTimes(date, item.durationMinutes);

    if (date !== getTodayString()) {
      return times;
    }

    const now = new Date();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();

    return times.filter((slot) => timeToMinutes(slot) > nowMinutes);
  }, [date, item.durationMinutes]);

  const unavailableTimes = useMemo(() => {
    if (!busy || busy.date !== date) return [];

    return availableTimes.filter((slot) => {
      const start = timeToMinutes(slot);
      const end = start + item.durationMinutes;

      return busy.slots.some(
        (other) => start < timeToMinutes(other.end) && end > timeToMinutes(other.start),
      );
    });
  }, [availableTimes, busy, date, item.durationMinutes]);

  async function confirm() {
    if (!date || !time) return;

    setSaving(true);
    setError("");

    const problem = await rescheduleMyAppointment(item.id, date, time);

    setSaving(false);

    if (problem) {
      setError(problem);
      return;
    }

    onDone(`Agendamento remarcado para ${longDate(date)} às ${time}.`);
  }

  return (
    <Overlay titleId="remarcar-titulo" onClose={onClose}>
      <h2 id="remarcar-titulo" className="mt-2 text-xl font-extrabold uppercase text-white">
        Remarcar horário
      </h2>
      <p className="mt-2 text-sm text-zinc-400">
        Os serviços e a duração continuam os mesmos. Escolha o novo dia e horário.
      </p>

      <Summary item={item} />

      <label htmlFor="nova-data" className="mt-6 block text-sm font-bold uppercase tracking-widest text-zinc-400">
        Novo dia
      </label>
      <input
        id="nova-data"
        type="date"
        value={date}
        min={getTodayString()}
        max={getMaxDateString()}
        onChange={(event) => {
          setDate(event.target.value);
          setTime("");
          setError("");
        }}
        className="mt-2 w-full rounded-md border border-zinc-700 bg-zinc-900/80 px-4 py-3 text-white outline-none [color-scheme:dark] focus:border-[#DC2626] focus:ring-2 focus:ring-[#DC2626]/30 sm:max-w-sm"
      />
      <p className="mt-2 text-xs text-zinc-500">Atendemos de segunda a sábado.</p>

      {date && busy?.date !== date && (
        <p className="mt-4 text-sm text-zinc-400">Carregando horários...</p>
      )}

      {date && busy?.date === date && (
        <TimeSelector
          selectedTime={time}
          availableTimes={availableTimes}
          unavailableTimes={unavailableTimes}
          onChange={(value) => {
            setTime(value);
            setError("");
          }}
        />
      )}

      {error && (
        <p role="alert" className="mt-4 border-l-4 border-[#DC2626] bg-black/40 p-3 text-sm text-zinc-200">
          {error}
        </p>
      )}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} disabled={saving} className={secondaryButton}>
          Voltar
        </button>
        <button
          type="button"
          onClick={confirm}
          disabled={saving || !date || !time}
          className={primaryButton}
        >
          {saving ? "Salvando..." : "Confirmar novo horário"}
        </button>
      </div>
    </Overlay>
  );
}
