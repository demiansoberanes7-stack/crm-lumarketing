/** Regresión de rentas, contratos y cobranza contra HTTP real y PostgreSQL aislada. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import postgres from "postgres";

const base = process.env.APP_BASE_URL ?? "http://127.0.0.1:3100";
if (!process.env.DATABASE_URL || new URL(process.env.DATABASE_URL).pathname !== "/zorro_test") {
  throw new Error("Esta prueba requiere DATABASE_URL apuntando a la base aislada zorro_test");
}
const host = new URL(base).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(host) && process.env.E2E_ALLOW_REMOTE !== "1") {
  throw new Error("La prueba sólo corre contra local salvo E2E_ALLOW_REMOTE=1");
}

const sql = postgres(process.env.DATABASE_URL, { max: 3 });
const suffix = `${Date.now().toString(36)}${randomUUID().slice(0, 4)}`;
const password = "password-e2e-123";
const passwordHash = await hashPassword(password);
const ownerEmail = `owner-rentas-${suffix}@zorro.test`;
const advisorEmail = `advisor-rentas-${suffix}@zorro.test`;
const foreignEmail = `foreign-rentas-${suffix}@zorro.test`;
let checks = 0;
let ownerCookie = "";
let advisorCookie = "";
let foreignCookie = "";
let ownerId;
let advisorId;
let orgId;
let propertyId;
let listingId;
let contractId;
let initialChargeId;
let depositChargeId;
let decemberChargeId;
let januaryChargeId;
let positiveAdjustmentId;
let negativeAdjustmentId;
let renewedContractId;

function check(name, condition, detail = "") {
  assert.ok(condition, `${name}${detail ? ` — ${JSON.stringify(detail)}` : ""}`);
  checks++;
  console.log(`OK ${name}`);
}

async function request(path, { method = "GET", body, cookie = ownerCookie, jar = "owner", headers = {} } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { origin: base, ...(cookie ? { cookie } : {}), ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) {
    const value = cookies.map((item) => item.split(";")[0]).join("; ");
    if (jar === "advisor") advisorCookie = value;
    else if (jar === "foreign") foreignCookie = value;
    else ownerCookie = value;
  }
  return { status: response.status, data: await response.json().catch(() => null) };
}

function mutate(path, body, idempotencyKey, options = {}) {
  return request(path, {
    ...options,
    method: "POST",
    body,
    headers: { "Idempotency-Key": idempotencyKey },
  });
}

async function signIn(email, jar) {
  const result = await request("/api/auth/sign-in/email", { method: "POST", cookie: "", jar, body: { email, password } });
  check(`login ${email}`, result.status === 200);
  return result.data.user.id;
}

async function createOwner(email, name, organizationName) {
  const userId = randomUUID();
  const organizationId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
      VALUES (${userId}, ${name}, ${email}, true, now(), now())`;
    await tx`INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (${randomUUID()}, ${userId}, 'credential', ${userId}, ${passwordHash}, now(), now())`;
    await tx`INSERT INTO organization (id, name, slug, created_at)
      VALUES (${organizationId}, ${organizationName}, ${`e2e-rentas-${suffix}-${userId.slice(0, 8)}`}, now())`;
    await tx`INSERT INTO member (id, organization_id, user_id, role, created_at)
      VALUES (${randomUUID()}, ${organizationId}, ${userId}, 'owner', now())`;
  });
  return { userId, organizationId };
}

try {
  let unauthenticatedStatus = 0;
  for (let attempt = 0; attempt < 90 && unauthenticatedStatus !== 401; attempt++) {
    const probe = await fetch(`${base}/api/rentas/contratos`);
    unauthenticatedStatus = probe.status;
    await probe.arrayBuffer();
    if (unauthenticatedStatus !== 401) await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  check("rentas requiere sesión", unauthenticatedStatus === 401);
  await sql`DELETE FROM rate_limit_bucket WHERE key LIKE '/sign-in/email:%' OR key LIKE '/sign-up/email:%'`;

  const owner = await createOwner(ownerEmail, "Owner rentas E2E", `Negocio rentas ${suffix}`);
  ownerId = owner.userId;
  orgId = owner.organizationId;
  advisorId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
      VALUES (${advisorId}, 'Asesor rentas E2E', ${advisorEmail}, true, now(), now())`;
    await tx`INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (${randomUUID()}, ${advisorId}, 'credential', ${advisorId}, ${passwordHash}, now(), now())`;
    await tx`INSERT INTO member (id, organization_id, user_id, role, created_at)
      VALUES (${randomUUID()}, ${orgId}, ${advisorId}, 'member', now())`;
  });
  const foreign = await createOwner(foreignEmail, "Owner ajeno rentas", `Negocio ajeno rentas ${suffix}`);
  await signIn(ownerEmail, "owner");
  await signIn(advisorEmail, "advisor");
  await signIn(foreignEmail, "foreign");

  const createdProperty = await request("/api/propiedades", { method: "POST", body: {
    property: { code: `RENT-${suffix}`, type: "casa", address: `Calle rentas ${suffix}`, city: "Tijuana", neighborhood: "Centro E2E" },
    listing: { operation: "venta", priceCents: 100_000_000, currency: "MXN" },
  } });
  check("crear propiedad para contrato", createdProperty.status === 201);
  propertyId = createdProperty.data.id;
  const createdListing = await request(`/api/propiedades/${propertyId}/publicaciones`, {
    method: "POST", body: { operation: "renta", priceCents: 310_000, currency: "USD" },
  });
  check("crear publicación de renta en USD", createdListing.status === 201);
  listingId = createdListing.data.listingId;
  const activated = await request(`/api/publicaciones/${listingId}/estado`, {
    method: "PATCH", body: { expectedStatus: "borrador", status: "activa", reason: null },
  });
  check("activar publicación antes del contrato", activated.status === 200);

  const baseContract = {
    propertyId,
    listingId,
    tenantName: `Inquilino E2E ${suffix}`,
    tenantPhone: "6641234567",
    tenantEmail: `inquilino-${suffix}@example.test`,
    advisorUserId: advisorId,
    monthlyRentCents: 310_000,
    depositCents: 62_000,
    currency: "USD",
    paymentDay: 31,
    startDate: "2026-11-10",
    endDate: "2027-02-20",
    notes: "Contrato temporal de prueba automatizada",
  };
  const invalidDate = await mutate("/api/rentas/contratos", { ...baseContract, startDate: "2026-11-31" }, "fecha-invalida-0001");
  check("rechaza fecha inexistente", invalidDate.status === 422 && invalidDate.data.error.code === "invalid_body" && /no existe/.test(invalidDate.data.error.message), invalidDate);
  const forbiddenCreate = await mutate("/api/rentas/contratos", baseContract, "asesor-crea-000001", { cookie: advisorCookie });
  check("asesor no crea contratos", forbiddenCreate.status === 403);
  const missingKey = await request("/api/rentas/contratos", { method: "POST", body: baseContract });
  check("mutación financiera exige idempotencia", missingKey.status === 422 && missingKey.data.error.code === "idempotency_key_required");

  const createKey = `contrato-${suffix}`;
  const createdContract = await mutate("/api/rentas/contratos", baseContract, createKey);
  check("crea contrato y cobro inicial", createdContract.status === 201);
  contractId = createdContract.data.contractId;
  initialChargeId = createdContract.data.initialChargeId;
  depositChargeId = createdContract.data.depositChargeId;
  const replay = await mutate("/api/rentas/contratos", baseContract, createKey);
  check("repetición de alta no duplica contrato", replay.status === 200 && replay.data.contractId === contractId && replay.data.initialChargeId === initialChargeId);
  const conflict = await mutate("/api/rentas/contratos", { ...baseContract, monthlyRentCents: 320_000 }, createKey);
  check("clave reutilizada con otros datos se rechaza", conflict.status === 409 && conflict.data.error.code === "idempotency_conflict");
  const overlap = await mutate("/api/rentas/contratos", { ...baseContract, tenantName: "Inquilino solapado" }, `overlap-${suffix}`);
  check("impide contratos activos solapados", overlap.status === 409 && overlap.data.error.code === "contract_overlap");

  let detail = await request(`/api/rentas/contratos/${contractId}`).then((result) => result.data);
  const initial = detail.charges.find((charge) => charge.id === initialChargeId);
  const deposit = detail.charges.find((charge) => charge.id === depositChargeId);
  check("prorrateo inicial y depósito conservan centavos y USD", initial?.amountCents === 217_000
    && initial?.prorationDays === 21 && initial?.prorationTotalDays === 30 && initial?.currency === "USD"
    && deposit?.amountCents === 62_000 && deposit?.currency === "USD");
  const propertyAfterCreate = (await request(`/api/propiedades/${propertyId}`)).data.property;
  check("contrato activo marca publicación como rentada", propertyAfterCreate.listings.find((item) => item.id === listingId)?.status === "rentada");
  check("detalle conserva bitácora de creación", detail.events.some((event) => event.eventType === "creado"));

  const advisorDetail = await request(`/api/rentas/contratos/${contractId}`, { cookie: advisorCookie });
  check("asesor asignado lee su contrato", advisorDetail.status === 200 && advisorDetail.data.contract.id === contractId);
  const foreignDetail = await request(`/api/rentas/contratos/${contractId}`, { cookie: foreignCookie });
  check("tenant ajeno no lee contrato", foreignDetail.status === 404);
  const foreignPayment = await mutate(`/api/rentas/cobros/${initialChargeId}/pagar`, { amountCents: 1_000, method: "spei" }, `foreign-pago-${suffix}`, { cookie: foreignCookie });
  check("tenant ajeno no cobra", foreignPayment.status === 404);

  const invalidMethod = await mutate(`/api/rentas/cobros/${initialChargeId}/pagar`, { amountCents: 1_000, method: "transferencia" }, `metodo-invalido-${suffix}`, { cookie: advisorCookie });
  check("rechaza método de pago no canónico", invalidMethod.status === 422 && invalidMethod.data.error.code === "invalid_body", invalidMethod);
  const partial = await mutate(`/api/rentas/cobros/${initialChargeId}/pagar`, { amountCents: 100_000, method: "spei", reference: "PAGO-PARCIAL" }, `pago-parcial-${suffix}`, { cookie: advisorCookie });
  check("asesor asignado registra pago parcial real", partial.status === 201 && partial.data.balanceCents === 117_000 && partial.data.status === "parcial");
  const partialReplay = await mutate(`/api/rentas/cobros/${initialChargeId}/pagar`, { amountCents: 100_000, method: "spei", reference: "PAGO-PARCIAL" }, `pago-parcial-${suffix}`, { cookie: advisorCookie });
  check("pago duplicado retorna el mismo pago", partialReplay.status === 200 && partialReplay.data.paymentId === partial.data.paymentId && partialReplay.data.balanceCents === 117_000);
  const paymentConflict = await mutate(`/api/rentas/cobros/${initialChargeId}/pagar`, { amountCents: 90_000, method: "spei" }, `pago-parcial-${suffix}`, { cookie: advisorCookie });
  check("clave de pago con otro importe se rechaza", paymentConflict.status === 409 && paymentConflict.data.error.code === "idempotency_conflict");
  const overpayment = await mutate(`/api/rentas/cobros/${initialChargeId}/pagar`, { amountCents: 117_001, method: "efectivo" }, `sobrepago-${suffix}`, { cookie: advisorCookie });
  check("rechaza sobrepago", overpayment.status === 422 && overpayment.data.error.code === "overpayment");

  const concurrent = await Promise.all([
    mutate(`/api/rentas/cobros/${initialChargeId}/pagar`, { amountCents: 58_000, method: "efectivo" }, `concurrente-a-${suffix}`, { cookie: advisorCookie }),
    mutate(`/api/rentas/cobros/${initialChargeId}/pagar`, { amountCents: 60_000, method: "efectivo" }, `concurrente-b-${suffix}`, { cookie: advisorCookie }),
  ]);
  check("concurrencia no permite sobrepagar", concurrent.filter((result) => result.status === 201).length === 1 && concurrent.some((result) => result.status === 422 && result.data.error.code === "overpayment"));
  const afterConcurrent = await request(`/api/rentas/contratos/${contractId}/cobros`).then((result) => result.data.charges.find((charge) => charge.id === initialChargeId));
  const [paymentRows] = await sql`SELECT count(*)::int AS count FROM rental_payment WHERE charge_id = ${initialChargeId}`;
  check("saldo y pagos concurrentes cuadran en PostgreSQL", afterConcurrent.balanceCents === 59_000 && paymentRows.count === 2);

  const december = await mutate(`/api/rentas/contratos/${contractId}/cobros`, { periodKey: "2026-12" }, `emision-diciembre-${suffix}`);
  check("emite diciembre completo", december.status === 201 && december.data.amountCents === 310_000);
  decemberChargeId = december.data.chargeId;
  const decemberReplay = await mutate(`/api/rentas/contratos/${contractId}/cobros`, { periodKey: "2026-12" }, `emision-diciembre-${suffix}`);
  check("emisión mensual es idempotente por periodo", decemberReplay.status === 200 && decemberReplay.data.created === false && decemberReplay.data.chargeId === decemberChargeId);
  const outside = await mutate(`/api/rentas/contratos/${contractId}/cobros`, { periodKey: "2027-03" }, `fuera-contrato-${suffix}`);
  check("no emite periodos fuera del contrato", outside.status === 422 && outside.data.error.code === "outside_contract");

  const adjustment = await mutate(`/api/rentas/contratos/${contractId}/prorrateo`, { newMonthlyCents: 400_000, effectiveDate: "2026-12-01" }, `ajuste-alza-${suffix}`);
  check("ajusta renta con prorrateo diario", adjustment.status === 200 && adjustment.data.adjustmentCents === 90_000, adjustment);
  positiveAdjustmentId = adjustment.data.adjustmentChargeId;
  const adjustmentReplay = await mutate(`/api/rentas/contratos/${contractId}/prorrateo`, { newMonthlyCents: 400_000, effectiveDate: "2026-12-01" }, `ajuste-alza-${suffix}`);
  check("repetición de ajuste no vuelve a modificar renta", adjustmentReplay.status === 200 && adjustmentReplay.data.replayed === true && adjustmentReplay.data.adjustmentChargeId === positiveAdjustmentId);
  const decrease = await mutate(`/api/rentas/contratos/${contractId}/prorrateo`, { newMonthlyCents: 300_000, effectiveDate: "2026-12-15" }, `ajuste-baja-${suffix}`);
  check("baja de renta genera crédito con signo negativo", decrease.status === 200 && decrease.data.adjustmentCents === -54_839);
  negativeAdjustmentId = decrease.data.adjustmentChargeId;
  const creditPayment = await mutate(`/api/rentas/cobros/${negativeAdjustmentId}/pagar`, { amountCents: 1, method: "spei" }, `credito-no-cobro-${suffix}`);
  check("un crédito no se puede cobrar como efectivo", creditPayment.status === 422 && creditPayment.data.error.code === "credit_not_payable");
  const january = await mutate(`/api/rentas/contratos/${contractId}/cobros`, { periodKey: "2027-01" }, `emision-enero-${suffix}`);
  check("periodo futuro usa la tasa histórica vigente", january.status === 201 && january.data.amountCents === 300_000);
  januaryChargeId = january.data.chargeId;
  const creditApplied = await mutate("/api/rentas/cobros/aplicar", { sourceChargeId: negativeAdjustmentId, targetChargeId: januaryChargeId, amountCents: 54_839 }, `aplicar-credito-${suffix}`);
  check("aplica crédito de ajuste a adeudo", creditApplied.status === 201);
  const creditReplay = await mutate("/api/rentas/cobros/aplicar", { sourceChargeId: negativeAdjustmentId, targetChargeId: januaryChargeId, amountCents: 54_839 }, `aplicar-credito-${suffix}`);
  check("aplicación de crédito es idempotente", creditReplay.status === 200 && creditReplay.data.applicationId === creditApplied.data.applicationId);
  const forbiddenCredit = await mutate("/api/rentas/cobros/aplicar", { sourceChargeId: negativeAdjustmentId, targetChargeId: januaryChargeId, amountCents: 1 }, `asesor-credito-${suffix}`, { cookie: advisorCookie });
  check("asesor no administra créditos", forbiddenCredit.status === 403);

  const depositPayment = await mutate(`/api/rentas/cobros/${depositChargeId}/pagar`, { amountCents: 62_000, method: "transferencia" }, `deposito-pago-${suffix}`);
  check("depósito exige método canónico", depositPayment.status === 422);
  const depositPaid = await mutate(`/api/rentas/cobros/${depositChargeId}/pagar`, { amountCents: 62_000, method: "spei" }, `deposito-pago-${suffix}`);
  check("registra efectivo del depósito", depositPaid.status === 201 && depositPaid.data.balanceCents === 0);
  const depositCredit = await mutate("/api/rentas/cobros/aplicar", { sourceChargeId: depositChargeId, targetChargeId: initialChargeId, amountCents: 40_000 }, `deposito-aplicado-${suffix}`);
  check("aplica parte del depósito al adeudo", depositCredit.status === 201);
  detail = await request(`/api/rentas/contratos/${contractId}`).then((result) => result.data);
  const depositAfterCredit = detail.charges.find((charge) => charge.id === depositChargeId);
  check("depósito retiene sólo el saldo no dispuesto", depositAfterCredit.depositHeldCents === 22_000 && depositAfterCredit.status === "parcial");
  const refund = await mutate(`/api/rentas/depositos/${depositChargeId}/reembolsar`, { amountCents: 22_000, method: "efectivo", reason: "Devolución final de depósito" }, `deposito-refund-${suffix}`);
  check("reembolsa depósito retenido", refund.status === 201 && refund.data.depositHeldCents === 0);
  const refundReplay = await mutate(`/api/rentas/depositos/${depositChargeId}/reembolsar`, { amountCents: 22_000, method: "efectivo", reason: "Devolución final de depósito" }, `deposito-refund-${suffix}`);
  check("reembolso duplicado no duplica salida de caja", refundReplay.status === 200 && refundReplay.data.refundId === refund.data.refundId);
  const overRefund = await mutate(`/api/rentas/depositos/${depositChargeId}/reembolsar`, { amountCents: 1, method: "efectivo", reason: "Exceso" }, `deposso-exceso-${suffix}`);
  check("rechaza reembolso superior al depósito", overRefund.status === 422 && overRefund.data.error.code === "refund_exceeded");

  const reassigned = await request(`/api/rentas/contratos/${contractId}`, { method: "PATCH", body: { advisorUserId: ownerId, paymentDay: 31 }, headers: { "Idempotency-Key": `reasignar-${suffix}` } });
  check("administrador reasigna contrato", reassigned.status === 200 && reassigned.data.contract.advisorUserId === ownerId);
  check("reasignación revoca acceso del asesor anterior", (await request(`/api/rentas/contratos/${contractId}`, { cookie: advisorCookie })).status === 404);
  const restored = await request(`/api/rentas/contratos/${contractId}`, { method: "PATCH", body: { advisorUserId: advisorId }, headers: { "Idempotency-Key": `restaurar-${suffix}` } });
  check("administrador restaura asignación", restored.status === 200 && restored.data.contract.advisorUserId === advisorId);

  const renewalBody = { endDate: "2027-04-30", monthlyRentCents: 300_000, depositCents: 0, advisorUserId: advisorId };
  const renewalKey = `renovacion-${suffix}`;
  const renewal = await mutate(`/api/rentas/contratos/${contractId}/renovar`, renewalBody, renewalKey);
  check("renueva contrato sin día de traslape", renewal.status === 201);
  renewedContractId = renewal.data.contractId;
  const renewalReplay = await mutate(`/api/rentas/contratos/${contractId}/renovar`, renewalBody, renewalKey);
  check("renovación duplicada retorna el mismo contrato", renewalReplay.status === 200 && renewalReplay.data.contractId === renewedContractId);
  const renewedDetail = await request(`/api/rentas/contratos/${renewedContractId}`).then((result) => result.data);
  check("renovación enlaza contrato y prorratea mes parcial", renewedDetail.contract.renewedFromContractId === contractId
    && renewedDetail.contract.startDate.slice(0, 10) === "2027-02-21"
    && renewedDetail.charges.find((charge) => charge.id === renewal.data.initialChargeId)?.amountCents === 85_714);

  const terminated = await mutate(`/api/rentas/contratos/${renewedContractId}/terminar`, { terminatedOn: "2027-02-25", reason: "Contrato terminado por prueba E2E" }, `terminacion-${suffix}`);
  check("terminación calcula ajuste final", terminated.status === 200 && terminated.data.listingReleased === true && terminated.data.adjustmentChargeId);
  const terminatedReplay = await mutate(`/api/rentas/contratos/${renewedContractId}/terminar`, { terminatedOn: "2027-02-25", reason: "Contrato terminado por prueba E2E" }, `terminacion-${suffix}`);
  check("terminación duplicada no libera dos veces", terminatedReplay.status === 200 && terminatedReplay.data.replayed === true);
  detail = await request(`/api/rentas/contratos/${renewedContractId}`).then((result) => result.data);
  const terminationAdjustment = detail.charges.find((charge) => charge.id === terminated.data.adjustmentChargeId);
  check("ajuste de terminación es crédito por días no cubiertos", terminationAdjustment?.amountCents === -32_143 && terminationAdjustment?.status === "credito", terminationAdjustment);
  const propertyAfterTermination = (await request(`/api/propiedades/${propertyId}`)).data.property;
  check("terminación real libera publicación rentada", propertyAfterTermination.listings.find((item) => item.id === listingId)?.status === "activa");
  const activeContract = await request(`/api/rentas/contratos/${renewedContractId}`).then((result) => result.data.contract);
  check("contrato terminado conserva fecha y motivo auditable", activeContract.status === "terminado" && activeContract.terminatedOn.slice(0, 10) === "2027-02-25");

  detail = await request(`/api/rentas/contratos/${contractId}`).then((result) => result.data);
  const initialFinal = detail.charges.find((charge) => charge.id === initialChargeId);
  const januaryFinal = detail.charges.find((charge) => charge.id === januaryChargeId);
  check("historial final conserva pagos, créditos y saldos reales", [17_000, 19_000].includes(initialFinal?.balanceCents)
    && initialFinal?.balanceCents === 217_000 - initialFinal?.paidCents - initialFinal?.appliedCents
    && januaryFinal?.balanceCents === 245_161 && januaryFinal?.appliedCents === 54_839
    && detail.payments.length === 3 && detail.refunds.length === 1 && detail.applications.length === 2, { initialFinal, januaryFinal, payments: detail.payments.length, refunds: detail.refunds.length, applications: detail.applications.length });
  check("listado de rentas respeta organización y asignación", (await request("/api/rentas/contratos", { cookie: foreignCookie })).data.contracts.length === 0
    && (await request("/api/rentas/contratos", { cookie: advisorCookie })).data.contracts.length === 2);

  console.log(`Rentas E2E: ${checks} comprobaciones correctas en zorro_test.`);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
