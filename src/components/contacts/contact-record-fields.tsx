"use client";

import { useEffect, useMemo, useState } from "react";
import { FileText, Flag, Target, UserRound } from "lucide-react";
import type { ContactDto } from "@/lib/types";
import type { CrmMember } from "@/components/member-picker";
import { CONTRACT_FIELD_GROUPS, type ContractField } from "@/components/contacts/contract-data-fields";
import { InlineField } from "@/components/ui/inline-field";
import { RecordGrid, RecordHero, RecordIcon, RecordSection } from "@/components/ui/record-sheet";
import { Pill } from "@/components/phone-list";
import type { Choice } from "@/components/ui/choice-field";
import { INSIGHT_TONES, type InsightTone } from "@/lib/chart-colors";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { CONTACT_TYPE_PIPELINES, contactTypeOptions, type ContactTypeLabels } from "@/lib/contact-type-labels";
import { MEDIUM_LABELS, MEDIUM_VALUES, SOCIAL_LABELS, SOCIAL_NETWORKS } from "@/lib/contact-medium";
import { contractFieldsFromContact, CONTRACT_DATA_LIMITS, updateContractData } from "@/lib/contract-client-data";
import { fichaEntries, fichaLabel, fichaValueText, parseFichaValue } from "@/lib/ficha";
import { CURRENCIES, formatMoneyCents, parseMoneyToCents } from "@/lib/money";
import { formatPhone } from "@/lib/utils";
import { SOURCE_LABELS, SOURCE_VALUES } from "@/server/contact-source";
import { camposPendientes, SECCIONES_CONTRATO } from "@/server/contratos/plantilla-corretaje";

const MEDIUM_CHOICES: Choice[] = [
  { value: "", label: "Sin capturar" },
  ...MEDIUM_VALUES.filter((value) => value !== "red_social").map((value) => ({ value, label: MEDIUM_LABELS[value] })),
  ...SOCIAL_NETWORKS.map((network) => ({ value: `red_social:${network}`, label: `${MEDIUM_LABELS.red_social} · ${SOCIAL_LABELS[network]}` })),
];
const PRIORITY_CHOICES: Choice[] = [
  { value: "", label: "Sin capturar" }, { value: "alta", label: "Alta" }, { value: "media", label: "Media" }, { value: "baja", label: "Baja" },
];
const STATUS_CHOICES: Choice[] = [
  { value: "activo", label: "Cliente · Activo" }, { value: "pausado", label: "Cliente · Pausado" },
  { value: "cerrado", label: "Cliente · Cerrado" }, { value: "perdido", label: "Cliente · Perdido" },
];
const MARITAL_CHOICES: Choice[] = [
  { value: "", label: "Sin capturar" },
  ...["Soltera", "Casada", "Divorciada", "Viuda", "Soltero", "Casado", "Divorciado", "Viudo"].map((value) => ({ value, label: value })),
];
/** Lo del negocio se captura en Ajustes, no en la ficha del cliente. */
const BUSINESS_FIELDS = new Set(
  SECCIONES_CONTRATO.flatMap((section) => section.campos).filter((field) => field.origen === "negocio").map((field) => field.clave)
);

const day = (value: string | null | undefined) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : "";
};
const longDay = (value: string) => value ? new Date(`${value}T12:00:00`).toLocaleDateString("es-MX", { dateStyle: "long" }) : "";
const pesos = (cents: number | null | undefined) => (cents == null ? "" : (cents / 100).toFixed(2));
const toCents = (value: string) => {
  if (!value) return null;
  const cents = parseMoneyToCents(value);
  if (cents === null) throw new Error("Captura un monto válido, como 1,200,000.00.");
  return cents;
};
/** Conserva a la vista un valor guardado que ya no está entre las opciones. */
const withCurrent = (choices: Choice[], value: string, label = value) =>
  choices.some((choice) => choice.value === value) ? choices : [{ value, label }, ...choices];

/** Todos los datos de un prospecto o cliente; cada uno se corrige tocándolo. */
export function ContactRecordFields({ contact, stage, tones, isAdmin, contactTypeLabels, save }: {
  contact: ContactDto;
  stage: { id: string; name: string } | null;
  tones: Record<"stage" | "channel" | "medium" | "source" | "priority" | "status", InsightTone>;
  isAdmin: boolean;
  contactTypeLabels: ContactTypeLabels;
  save: (patch: Record<string, unknown>) => Promise<void>;
}) {
  const [stages, setStages] = useState<Choice[]>([]);
  const [members, setMembers] = useState<CrmMember[]>([]);
  const tipo = contact.tipo ?? "prospecto";

  useEffect(() => {
    let active = true;
    fetch(`/api/pipeline/stages?pipeline=${CONTACT_TYPE_PIPELINES[tipo]}`)
      .then((response) => response.ok ? response.json() as Promise<{ stages?: { id: string; name: string }[] }> : null)
      .then((data) => { if (active && Array.isArray(data?.stages)) setStages(data.stages.map(({ id, name }) => ({ value: id, label: name }))); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [tipo]);
  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    fetch("/api/members")
      .then((response) => response.ok ? response.json() as Promise<{ members?: CrmMember[] }> : null)
      .then((data) => { if (active) setMembers(data?.members ?? []); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [isAdmin]);

  const text = (key: string) => (value: string) => save({ [key]: value || null });
  const ficha = contact.ficha ?? {};
  const fichaText = (key: string) => (typeof ficha[key] === "string" ? ficha[key] as string : "");
  const contractData = contact.contractData ?? {};
  const birthDate = day(contact.birthDate);
  const missing = useMemo(() => camposPendientes(contractFieldsFromContact({ ...contact, birthDate, contractData: contact.contractData ?? {} }))
    .filter(({ clave }) => !BUSINESS_FIELDS.has(clave)).map(({ etiqueta }) => etiqueta), [contact, birthDate]);
  const tone = (key: keyof typeof tones) => INSIGHT_TONES[tones[key]].text;
  const medium = contact.medium === "red_social" ? `red_social:${contact.mediumDetail ?? ""}` : contact.medium ?? "";
  const captured = contact.source?.source === "capturada";
  const extra = fichaEntries(ficha).filter(([key]) => key !== "email" && key !== "interests");

  const contractField = ({ key, label, kind, placeholder }: ContractField) => {
    const value = contractData[key] ?? "";
    return (
      <InlineField
        key={key} label={label} value={value} placeholder={placeholder} limit={CONTRACT_DATA_LIMITS[key]}
        className={kind === "area" ? "col-span-full" : undefined}
        kind={key === "MONEDA" ? "select" : kind === "fecha" ? "date" : kind === "monto" ? "money" : kind === "area" ? "area" : "text"}
        allowText={kind === "monto"}
        display={kind === "fecha" ? longDay(value) : undefined}
        options={withCurrent([{ value: "", label: "Sin capturar" }, ...CURRENCIES.map((currency) => ({ value: currency, label: currency }))], value)}
        onSave={(next) => save({ contractData: updateContractData(contractData, key, next) })}
      />
    );
  };

  return (
    <>
      <RecordHero
        className="mb-3"
        data-contact-summary
        lead={<RecordIcon icon={Target} className="h-12 w-12 rounded-[14px] max-md:h-10 max-md:w-10" />}
        aside={contact.amountCents == null ? null : <>
          <p className="text-xs text-text-2">Monto</p>
          <p className="text-base font-bold tabular-nums text-success-text max-md:text-sm">{formatMoneyCents(contact.amountCents, "MXN")}</p>
        </>}
        footer={<>
          <Pill>{contactTypeLabels[tipo as keyof ContactTypeLabels] ?? tipo}</Pill>
          {contact.priority && <Pill tone={contact.priority === "alta" ? "danger" : contact.priority === "media" ? "warning" : "neutral"}>Prioridad {contact.priority}</Pill>}
          {contact.archivedAt && <Pill tone="warning">Archivado</Pill>}
        </>}
      >
        <p className="text-xs text-text-2">Va en la etapa</p>
        <p className="break-words text-lg font-bold leading-snug max-md:text-[15px]">{stage?.name ?? contact.stageName ?? "Sin etapa"}</p>
      </RecordHero>

      <RecordSection icon={UserRound} title="Datos básicos" data-contact-record>
        <RecordGrid>
          <InlineField label="Nombre" className="col-span-full" value={contact.name} required limit={120} onSave={(name) => save({ name })} />
          <InlineField label="Teléfono" kind="tel" value={contact.phone ?? ""} display={contact.phone ? formatPhone(contact.phone) : null} limit={20} tone="text-success-text" onSave={text("phone")} />
          <InlineField label="Canal" value={CHANNEL_LABEL[contact.channel as Channel] ?? contact.channel} tone={tone("channel")} />
          <InlineField label="Correo" className="col-span-full" kind="email" value={fichaText("email")} onSave={(email) => save({ ficha: { email: email || null } })} />
          <InlineField
            label="Medio de contacto" className="col-span-full" kind="select" value={medium} tone={tone("medium")} options={withCurrent(MEDIUM_CHOICES, medium, MEDIUM_LABELS.red_social)}
            onSave={(value) => { const [kind, detail] = value.split(":"); return save({ medium: kind || null, mediumDetail: detail || null }); }}
          />
        </RecordGrid>
      </RecordSection>

      <RecordSection icon={Flag} title="Seguimiento" className="mt-3" data-contact-followup>
        <RecordGrid>
          <InlineField label="Tipo de contacto" kind="select" value={tipo} options={contactTypeOptions(contactTypeLabels)} onSave={(value) => save({ tipo: value })} />
          <InlineField label="Prioridad" kind="select" value={contact.priority ?? ""} options={PRIORITY_CHOICES} tone={tone("priority")} onSave={text("priority")} />
          {stage || stages.length > 0 ? (
            <InlineField
              label="Etapa" className="col-span-full" kind="select" value={stage?.id ?? ""} tone={tone("stage")}
              options={withCurrent(stages, stage?.id ?? "", stage?.name ?? "Sin capturar")}
              onSave={(stageId) => save({ stageId })}
            />
          ) : <InlineField label="Etapa" className="col-span-full" value={contact.stageName ?? ""} tone={tone("stage")} />}
          {isAdmin ? (
            <InlineField
              label="Responsable" className="col-span-full" kind="select" value={contact.assignedUserId ?? ""}
              options={withCurrent([{ value: "", label: "Sin asignar" }, ...members.map((member) => ({ value: member.userId, label: member.name || member.email }))], contact.assignedUserId ?? "", contact.assignedUserName ?? "Miembro no disponible")}
              onSave={text("assignedUserId")}
            />
          ) : <InlineField label="Responsable" className="col-span-full" value={contact.assignedUserName ?? "Sin asignar"} />}
          <InlineField label="Monto" kind="money" value={pesos(contact.amountCents)} display={formatMoneyCents(contact.amountCents, "MXN")} tone="text-success-text" onSave={async (value) => save({ amountCents: toCents(value) })} />
          {contact.estado === "cliente" && !contact.archivedAt
            ? <InlineField label="Estado" kind="select" value={contact.customerStatus ?? "activo"} options={STATUS_CHOICES} tone={tone("status")} onSave={(customerStatus) => save({ customerStatus })} />
            : <InlineField label="Estado" value={contact.archivedAt ? "Archivado" : "Prospecto"} tone={tone("status")} />}
          <InlineField
            label="Fuente" className="col-span-full" kind="select" value={captured ? contact.source!.value : ""} tone={tone("source")}
            options={[
              { value: "", label: contact.source && !captured ? `${SOURCE_LABELS[contact.source.value]} · deducida` : "Sin identificar" },
              ...SOURCE_VALUES.map((value) => ({ value, label: SOURCE_LABELS[value] })),
            ]}
            onSave={text("source")}
          />
          {contact.source?.value === "compra" && (
            <>
              <InlineField label="Producto comprado" value={contact.purchaseProduct ?? ""} limit={255} onSave={text("purchaseProduct")} />
              <InlineField label="Fecha de compra" kind="date" value={day(contact.purchaseDate)} display={longDay(day(contact.purchaseDate))} onSave={text("purchaseDate")} />
              <InlineField label="Monto de compra" kind="money" value={pesos(contact.purchaseAmountCents)} display={formatMoneyCents(contact.purchaseAmountCents ?? null, "MXN")} onSave={async (value) => save({ purchaseAmountCents: toCents(value) })} />
            </>
          )}
          <InlineField label="Intereses" kind="area" className="col-span-full" value={fichaText("interests")} onSave={(interests) => save({ ficha: { interests: interests || null } })} />
          {extra.map(([key, value]) => (
            <InlineField key={key} label={fichaLabel(key)} value={fichaValueText(value)} onSave={(next) => save({ ficha: { [key]: next ? parseFichaValue(next, value) : null } })} />
          ))}
        </RecordGrid>
      </RecordSection>

      {/* Los datos para contrato se piden cuando ya es cliente. */}
      {contact.estado === "cliente" && <details className="record-section mt-3" data-contact-contract>
        <summary className="cursor-pointer text-base font-bold max-md:text-sm"><span className="inline-flex w-[calc(100%-1.5rem)] items-center gap-3 align-middle"><RecordIcon icon={FileText} />Datos del contrato</span></summary>
        <p data-contract-missing className={`my-3 rounded-md border p-2 text-xs ${missing.length ? "border-warning-soft bg-warning-tint text-warning-text" : "border-success-soft bg-success-tint text-success-text"}`}>
          {missing.length ? `Para el contrato falta: ${missing.join(", ")}.` : "El contrato de este cliente se llenará completo."}
        </p>
        <RecordGrid>
          <InlineField label="RFC" value={contact.rfc ?? ""} limit={20} onSave={text("rfc")} />
          <InlineField label="Fecha de nacimiento" kind="date" value={birthDate} display={longDay(birthDate)} onSave={text("birthDate")} />
          <InlineField label="Domicilio" className="col-span-full" value={contact.address ?? ""} limit={500} onSave={text("address")} />
          <InlineField label="Lugar de nacimiento" value={contact.birthPlace ?? ""} limit={120} onSave={text("birthPlace")} />
          <InlineField label="Ocupación" value={contact.occupation ?? ""} limit={120} onSave={text("occupation")} />
          <InlineField label="Estado civil" kind="select" value={contact.maritalStatus ?? ""} options={withCurrent(MARITAL_CHOICES, contact.maritalStatus ?? "")} onSave={text("maritalStatus")} />
          {contractField({ key: "REPRESENTANTE_COMPRADOR", label: "Representante legal (opcional)" })}
          {CONTRACT_FIELD_GROUPS.flatMap((group) => group.fields).map(contractField)}
        </RecordGrid>
      </details>}
    </>
  );
}
