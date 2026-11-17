// All reads and writes for the app screens. Every call checks the session and
// roles here on the server; every write runs in one transaction (with its audit
// entry and notifications) and returns a fresh snapshot for the caller.
import { getDb, type Tx } from "./db/client.server";
import {
  rememberAppUrl,
  requirePermission,
  requireUser,
  type SessionUser,
} from "./auth/session.server";
import { recordPublication } from "./auth/booking-links.server";
import { enqueuePublication, mailLatecomersInBackground } from "./mail/mail-queue.server";
import { escapeHtml, layout, sendMail } from "./auth/mail.server";
import { AppError } from "@/lib/app-error";
import { startOfDay } from "@/lib/dates";
import { isEmployeePickupPoint } from "@/lib/guest-order.schemas";
import { isRoleValue, ROLE_LABEL } from "@/lib/auth-constants";
import { canManageAccount, hasPermission } from "@/lib/permissions";
import type {
  AppNotification,
  AppSettings,
  AppSnapshot,
  AuditLog,
  BatchTotals,
  CancellationRequest,
  CollectionRecord,
  DailyMilkBatch,
  DeliveryPoint,
  DeliveryRecord,
  Employee,
  Order,
} from "@/lib/types";
import type {
  BatchStatusInput,
  DeleteBatchInput,
  CollectionInput,
  ConfirmOrderInput,
  CreateBatchInput,
  DeliveryPointActiveInput,
  DeliveryPointIdInput,
  DeliveryRecordInput,
  EmployeeActiveInput,
  EmployeeIdInput,
  OrderActionInput,
  OrderReasonInput,
  SaveDeliveryPointInput,
  SaveEmployeeInput,
  SaveSettingsInput,
  UpdateOrderInput,
} from "@/lib/app-data.schemas";

export interface MutationResult<T> {
  result: T;
  snapshot: AppSnapshot;
}

// Raw database rows; they're mapped to the typed app models below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;

const iso = (value: Date | string) => new Date(value).toISOString();

// Who may do what lives in src/lib/permissions.ts; every write below checks a permission.

// Notification audiences a user sees; a Super Admin also sees what's addressed to System Admins.
const audiencesFor = (roles: SessionUser["roles"]) => [
  "All",
  ...roles.map((r) => ROLE_LABEL[r]),
  ...(roles.includes("super_admin") ? ["System Admin"] : []),
];

const isStaff = (user: SessionUser) => user.roles.some((r) => r !== "employee");

// ---------------------------------------------------------------------------
// Row mapping

const toEmployee = (r: Row): Employee => ({
  id: r.id,
  name: r.name,
  companyEmail: r.company_email,
  phone: r.phone,
  department: r.department,
  designation: r.designation ?? "",
  site: r.site,
  floorNo: r.floor_no ?? "",
  businessUnitCode: r.business_unit_code ?? null,
  active: r.active,
});

const toDeliveryPoint = (r: Row): DeliveryPoint => ({
  id: r.id,
  name: r.name,
  address: r.address,
  coordinatorName: r.coordinator_name,
  active: r.active,
});

const toBatch = (r: Row): DailyMilkBatch => ({
  batchNo: r.batch_no,
  productionDate: iso(r.production_date),
  product: r.product,
  producedLitres: r.produced_litres,
  saleableLitres: r.saleable_litres,
  bookedLitres: Number(r.booked_litres ?? 0),
  ratePerLitre: Number(r.rate_per_litre),
  minOrder: Number(r.min_order),
  maxOrder: r.max_order,
  employeeCap: r.employee_cap,
  bookingCutoff: iso(r.booking_cutoff),
  deliveryDate: iso(r.delivery_date),
  deliveryWindow: r.delivery_window,
  deliveryPoints: r.delivery_points ?? [],
  note: r.note,
  status: r.status,
  audience: r.audience ?? "all",
  recipientIds: r.recipient_ids ?? [],
});

const toOrder = (r: Row): Order => ({
  orderNo: r.order_no,
  employeeId: r.employee_id ?? "",
  ...(r.employee_id == null
    ? {
        guest: {
          name: r.guest_name ?? "",
          phone: r.guest_phone ?? "",
          email: r.guest_email ?? "",
          address: r.guest_address ?? "",
          floor: r.guest_floor ?? "",
          profile: r.guest_profile ?? "",
        },
      }
    : {}),
  batchNo: r.batch_no,
  litres: Number(r.litres),
  rate: Number(r.rate),
  amount: Number(r.amount),
  deliveryPointId: r.delivery_point_id,
  status: r.status,
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
  ...(r.payment_method != null ? { paymentMethod: r.payment_method } : {}),
  ...(r.collection_time != null ? { collectionTime: r.collection_time } : {}),
});

const toCancellationRequest = (r: Row): CancellationRequest => ({
  requestNo: r.request_no,
  orderNo: r.order_no,
  employeeId: r.employee_id,
  requestedAt: iso(r.requested_at),
  status: r.status,
  ...(r.decided_at != null ? { decidedAt: iso(r.decided_at) } : {}),
  ...(r.decided_by != null ? { decidedBy: r.decided_by } : {}),
  ...(r.rejection_reason != null ? { rejectionReason: r.rejection_reason } : {}),
});

const toDeliveryRecord = (r: Row): DeliveryRecord => ({
  couponNo: r.coupon_no,
  orderNo: r.order_no,
  recipientName: r.recipient_name,
  contact: r.contact,
  dateTime: iso(r.date_time),
  location: r.location,
  floor: r.floor,
  quantity: Number(r.quantity),
  receiverName: r.receiver_name,
  remarks: r.remarks,
});

const toCollection = (r: Row): CollectionRecord => ({
  orderNo: r.order_no,
  amountDue: Number(r.amount_due),
  amountCollected: Number(r.amount_collected),
  method: r.method,
  reference: r.reference,
  status: r.status,
  collectorName: r.collector_name,
  date: iso(r.date),
});

const toAuditLog = (r: Row): AuditLog => ({
  id: r.id,
  user: r.actor,
  action: r.action,
  record: r.record,
  oldValue: r.old_value,
  newValue: r.new_value,
  timestamp: iso(r.created_at),
});

const toNotification = (r: Row): AppNotification => ({
  id: r.id,
  kind: r.kind,
  audience: r.audience,
  title: r.title,
  body: r.body,
  timestamp: iso(r.created_at),
  read: r.read,
});

const toSettings = (r: Row): AppSettings => ({
  ratePerLitre: Number(r.rate_per_litre),
  bookingCutoff: r.booking_cutoff,
  employeeCap: r.employee_cap,
  minOrder: Number(r.min_order),
  deliveryWindow: r.delivery_window,
  emailAlerts: r.email_alerts,
  smsAlerts: r.sms_alerts,
  autoClose: r.auto_close,
  terms: r.terms,
});

// ---------------------------------------------------------------------------
// Reads

/** Everything the signed-in user may see. Employees without a staff role see only their own records. */
export async function readSnapshot(user?: SessionUser): Promise<AppSnapshot> {
  const me = user ?? (await requireUser());
  const staff = isStaff(me);
  const own = staff ? null : me.employeeId; // null = no per-employee restriction
  const audiences = audiencesFor(me.roles);

  const sql = await getDb();
  const rows = await sql.begin("isolation level repeatable read read only", (tx) =>
    Promise.all([
      tx`select (extract(epoch from clock_timestamp()) * 1000000)::bigint as version`,
      // The roster: everyone who can book milk. Staff-only accounts (invited, no employee role)
      // aren't on it, and neither is anyone deleted -- a row kept back so its orders still have a
      // subject is not a member of the directory and must not be listed as one.
      tx`
        select e.* from employees e
        where (${own}::text is null or e.id = ${own})
          and e.deleted_at is null
          and (e.account_status is null
               or exists (select 1 from user_roles r
                          where r.employee_id = e.id and r.role = 'employee' and r.revoked_at is null)
               or not exists (select 1 from user_roles r where r.employee_id = e.id and r.revoked_at is null))
        order by e.seq desc`,
      tx`
        select b.*,
               coalesce(array_agg(distinct bdp.delivery_point_id)
                          filter (where bdp.delivery_point_id is not null), '{}') as delivery_points,
               coalesce(array_agg(distinct br.employee_id)
                          filter (where br.employee_id is not null), '{}') as recipient_ids,
               -- Everyone's bookings, guests included: an employee's snapshot carries only their
               -- own orders, so remaining litres can't be worked out from those on the client.
               (select coalesce(sum(o.litres), 0) from orders o
                 where o.batch_no = b.batch_no and o.status <> 'Cancelled') as booked_litres
        from batches b
        left join batch_delivery_points bdp on bdp.batch_no = b.batch_no
        left join batch_recipients br on br.batch_no = b.batch_no
        where ${staff} or b.status <> 'Draft'
        group by b.batch_no
        order by b.seq desc`,
      tx`select code, name from business_units where is_active order by position, name`,
      tx`select * from delivery_points order by seq`,
      tx`select * from orders where ${own}::text is null or employee_id = ${own} order by seq desc`,
      tx`select * from cancellation_requests where ${own}::text is null or employee_id = ${own} order by seq desc`,
      tx`
        select d.* from delivery_records d join orders o on o.order_no = d.order_no
        where ${own}::text is null or o.employee_id = ${own}
        order by d.seq desc`,
      tx`
        select c.* from collections c join orders o on o.order_no = c.order_no
        where ${own}::text is null or o.employee_id = ${own}
        order by c.updated_at desc, c.seq desc`,
      tx`select * from audit_logs where ${staff} order by created_at desc, seq desc`,
      tx`
        select n.*, exists (select 1 from notification_reads r
                            where r.notification_id = n.id and r.employee_id = ${me.employeeId}) as read
        from notifications n
        where n.audience = any(${audiences})
          and (n.recipient_employee_id is null or n.recipient_employee_id = ${me.employeeId})
        order by n.created_at desc, n.seq desc`,
      tx`select * from app_settings limit 1`,
      tx`
        select batch_no, final_booked_litres, final_delivered_litres from batches
        where final_booked_litres is not null`,
    ]),
  );
  const [
    clock,
    employees,
    batches,
    units,
    points,
    orders,
    requests,
    deliveries,
    collections,
    audits,
    notes,
    settings,
    totals,
  ] = rows as unknown as Row[][];

  const batchTotals: Record<string, BatchTotals> = {};
  for (const b of totals!) {
    batchTotals[b.batch_no] = {
      booked: Number(b.final_booked_litres),
      delivered: Number(b.final_delivered_litres ?? 0),
    };
  }

  return {
    version: Number(clock![0]!.version),
    employees: employees!.map(toEmployee),
    businessUnits: units!.map((u) => ({ code: u.code, name: u.name })),
    batches: batches!.map(toBatch),
    batchTotals,
    deliveryPoints: points!.map(toDeliveryPoint),
    orders: orders!.map(toOrder),
    cancellationRequests: requests!.map(toCancellationRequest),
    deliveryRecords: deliveries!.map(toDeliveryRecord),
    collections: collections!.map(toCollection),
    auditLogs: audits!.map(toAuditLog),
    notifications: notes!.map(toNotification),
    settings: toSettings(settings![0]!),
  };
}

// ---------------------------------------------------------------------------
// Write helpers

async function mutate<T>(
  user: SessionUser,
  work: (tx: Tx) => Promise<T>,
): Promise<MutationResult<T>> {
  const sql = await getDb();
  let result: T;
  try {
    result = (await sql.begin((tx) => work(tx))) as T;
  } catch (error) {
    throw toClientError(error);
  }
  return { result, snapshot: await readSnapshot(user) };
}

function toClientError(error: unknown): Error {
  if (error instanceof AppError) return error;
  const code = (error as { code?: string } | null)?.code;
  if (code === "23505") return new AppError("That record already exists.");
  if (code === "23503")
    return new AppError("That change refers to a record that doesn't exist or is still in use.");
  if (code === "23514") return new AppError("Some values are outside the allowed range.");
  console.error("[db] write failed", error);
  return new AppError("Something went wrong saving your change. Please try again.");
}

/**
 * Takes an Employee ID off a row that has already been deleted, so it can be used again.
 *
 * Deleting frees the ID as it goes, but that has not always been true, and a database carrying a
 * row soft-deleted by the older code still has that person's ID locked away. The symptom was
 * unhelpful in a particular way: every check that looks somebody up hides deleted rows, so the
 * form said the ID was free and the primary key -- which has no opinion about `deleted_at` --
 * refused the insert. What came back was "That record already exists", naming neither the field
 * nor the record, about a person the admin had deleted themselves.
 *
 * Fixing it in a migration would fix the databases that existed when the migration was written.
 * Doing it here fixes it wherever it is found: the ID is released at the moment somebody tries to
 * use it, so the next attempt succeeds whatever state the row was left in.
 *
 * The two paths are the ones deletion itself uses. A row with orders behind it cannot go --
 * `orders.employee_id` is `on delete restrict`, because reconciliation and the revenue reports
 * read them -- so it is renamed to a tombstone and stripped of anything that identifies a person.
 * A row with nothing attached goes entirely.
 */
async function releaseDeletedId(tx: Tx, id: string, actor: string): Promise<void> {
  // Before the rename, which cascades `employee_id` and would leave this matching nothing.
  await tx`
    update batch_emails
    set employee_name = 'Deleted employee', employee_ref = '', to_address = '',
        department = '', designation = '', phone = '', location = ''
    where employee_id = ${id}`;
  await tx`
    update mail_campaign_recipients
    set employee_name = 'Deleted employee', employee_ref = '', to_address = '',
        department = '', designation = '', business_unit = '', location = ''
    where employee_id = ${id}`;

  const [attached] = await tx<Row[]>`
    select exists (select 1 from orders where employee_id = ${id})
        or exists (select 1 from cancellation_requests where employee_id = ${id}) as any_orders`;

  if (attached?.any_orders) {
    await tx`
      update employees set
        id = 'DEL-' || seq::text,
        name = 'Deleted employee',
        company_email = '',
        former_company_email = null,
        phone = '',
        department = '',
        designation = '',
        site = '',
        floor_no = null,
        business_unit_code = null,
        date_of_birth = null,
        deleted_by = coalesce(deleted_by, ${actor}),
        account_status = null,
        password_hash = null,
        active = false,
        updated_at = now()
      where id = ${id}`;
  } else {
    await tx`delete from employees where id = ${id}`;
  }
}

/**
 * Clears the in-app notices that name a record being deleted.
 *
 * Notifications carry no foreign key -- they are a title and a body written at the time, and the
 * order or batch they are about appears only inside that prose. So deleting the record leaves
 * "Payment outstanding on ORD-10001" sitting in somebody's list pointing at nothing, which is the
 * orphan this removes.
 *
 * Matched on the identifier, which is safe because order and batch numbers are unique tokens: a
 * notice mentioning ORD-10001 is about ORD-10001 and nothing else. Audit entries are deliberately
 * left alone -- they are the record of what was done, including this deletion, and are not about
 * the order so much as about the people acting on it.
 */
function forgetNotices(tx: Tx, reference: string) {
  const needle = `%${reference}%`;
  return tx`delete from notifications where title like ${needle} or body like ${needle}`;
}

function audit(
  tx: Tx,
  entry: { actor: string; action: string; record: string; oldValue: string; newValue: string },
) {
  return tx`
    insert into audit_logs (actor, action, record, old_value, new_value)
    values (${entry.actor}, ${entry.action}, ${entry.record}, ${entry.oldValue}, ${entry.newValue})`;
}

function notify(
  tx: Tx,
  n: {
    kind: AppNotification["kind"];
    audience: AppNotification["audience"];
    title: string;
    body: string;
    recipient?: string | null;
  },
) {
  // A guest order has no employee to tell. Without this the row would have no recipient, which
  // is what an announcement to every employee looks like.
  if ("recipient" in n && !n.recipient) return Promise.resolve([]);
  return tx`
    insert into notifications (kind, audience, title, body, recipient_employee_id)
    values (${n.kind}, ${n.audience}, ${n.title}, ${n.body}, ${n.recipient ?? null})`;
}

const lock = (tx: Tx, key: number) => tx`select pg_advisory_xact_lock(${key})`;
const LOCK_BATCH_NO = 4_217_002;
const LOCK_EMPLOYEE_ID = 4_217_003;
const LOCK_DELIVERY_POINT_ID = 4_217_004;

async function lockOrder(tx: Tx, orderNo: string): Promise<Row> {
  const [order] = await tx<Row[]>`select * from orders where order_no = ${orderNo} for update`;
  if (!order) throw new AppError(`Order ${orderNo} doesn't exist.`);
  // numeric arrives as text: "1.5", and "2.0" for a whole litre.
  order.litres = Number(order.litres);
  return order;
}

// ---------------------------------------------------------------------------
// Batches

export async function setBatchStatus({ batchNo, status }: BatchStatusInput) {
  const user = await requirePermission("batches.manage");
  // Queued inside the transaction, sent after it commits: the mail server must not be able to
  // hold the publish open, or roll it back by failing.
  let publicationId: string | null = null;
  const outcome = await mutate(user, async (tx) => {
    const [batch] = await tx<
      Row[]
    >`select status, rate_per_litre from batches where batch_no = ${batchNo} for update`;
    if (!batch) throw new AppError(`Batch ${batchNo} doesn't exist.`);
    if (batch.status === status) return;

    if (status === "Closed") {
      await tx`
        update batches set
          status = 'Closed',
          updated_at = now(),
          final_booked_litres = (select coalesce(sum(litres), 0) from orders
                                 where batch_no = ${batchNo} and status <> 'Cancelled'),
          final_delivered_litres = (select coalesce(sum(litres), 0) from orders
                                    where batch_no = ${batchNo} and status = 'Delivered')
        where batch_no = ${batchNo}`;
    } else {
      await tx`update batches set status = ${status}, updated_at = now() where batch_no = ${batchNo}`;
    }

    await audit(tx, {
      actor: user.fullName,
      action: "Changed batch status",
      record: batchNo,
      oldValue: batch.status,
      newValue: status,
    });
    if (status === "Active") {
      const title = "Fresh milk available today";
      const body = `Batch ${batchNo} is live at ৳${Number(batch.rate_per_litre)}/L — book before the cut-off.`;

      // The in-app notice follows the batch's audience, the same as the email does. A batch
      // announced to three people that still tells three hundred and sixty "fresh milk available
      // today" has only moved the announcement to a different channel; the people who see it
      // have no link and nothing to act on.
      const [chosen] = (await tx<Row[]>`
        select audience from batches where batch_no = ${batchNo}`) as unknown as [
        { audience: string },
      ];
      if (chosen?.audience === "selected") {
        const recipients = await tx<Row[]>`
          select br.employee_id
          from batch_recipients br
          join employees e on e.id = br.employee_id
          where br.batch_no = ${batchNo} and e.active and e.deleted_at is null`;
        for (const r of recipients) {
          await notify(tx, {
            kind: "BatchPublished",
            audience: "Employee",
            title,
            body,
            recipient: r["employee_id"] as string,
          });
        }
      } else {
        await notify(tx, { kind: "BatchPublished", audience: "All", title, body });
      }

      publicationId = await recordPublication(tx, batchNo, {
        name: user.fullName,
        employeeId: user.employeeId,
      });
    }
  });

  // The rows are committed, so the mail is safe whatever happens next. Handing them to the queue
  // is the last step: the worker sends them at the rate the provider allows, retries what it has
  // to, and carries on across restarts. The operator gets their answer in the meantime -- a full
  // directory is a quarter of an hour of paced sending, which is nobody's page load.
  if (publicationId) {
    const id = publicationId as string;
    // The worker has no request to read the site's address from; this request does.
    rememberAppUrl();
    void enqueuePublication(id).catch((error: unknown) =>
      console.error("[mail] queueing booking links failed", error),
    );
  }
  return outcome;
}

/**
 * Deletes a batch and everything that belongs to it. Super Admin only, except for a draft, which
 * anyone who manages batches may delete.
 *
 * `orders.batch_no` is `on delete restrict`, deliberately, so a batch with bookings behind it
 * cannot be removed by accident. That is why the orders are deleted first and explicitly, rather
 * than relying on a cascade: removing a day's takings should be something the code says out loud.
 *
 * What goes, and why it has to:
 *
 *   orders          -> collections, delivery_records, cancellation_requests, by cascade.
 *                      A collection is money owed on an order and a coupon is the handover of
 *                      one; neither means anything once the order has gone.
 *   the batch        -> batch_delivery_points, batch_recipients, booking_links, and
 *                      batch_publications with their batch_emails, by cascade. A booking link
 *                      that opens a batch that no longer exists is a dead link, and an email
 *                      record is the announcement of a day that is being erased.
 *
 * The count of what was removed is returned so the screen can say what it did rather than just
 * that it worked -- "3 orders, 2 collections" is the difference between a confirmation and a
 * surprise.
 */
export async function deleteBatch({ batchNo, confirmBatchNo }: DeleteBatchInput) {
  // Whoever makes batches may throw away a draft: it was never published, so nothing was sent and
  // nobody booked. Anything that has been published is still the Super Admin's alone.
  const user = await requirePermission("batches.manage");
  if (batchNo !== confirmBatchNo) throw new AppError("Type the batch number to confirm.");
  return mutate(user, async (tx) => {
    const [batch] = await tx<Row[]>`
      select batch_no, status, product from batches where batch_no = ${batchNo} for update`;
    if (!batch) throw new AppError(`Batch ${batchNo} doesn't exist.`);
    if (batch.status !== "Draft" && !hasPermission(user.roles, "batches.delete")) {
      throw new AppError("Only a Super Admin can delete a batch that has been published.");
    }

    // Counted before anything is removed, so the numbers describe what was actually there.
    const [counts] = (await tx<Row[]>`
      select
        (select count(*) from orders where batch_no = ${batchNo})::int as orders,
        (select count(*) from collections c join orders o on o.order_no = c.order_no
          where o.batch_no = ${batchNo})::int as collections,
        (select count(*) from delivery_records d join orders o on o.order_no = d.order_no
          where o.batch_no = ${batchNo})::int as coupons,
        (select count(*) from booking_links where batch_no = ${batchNo})::int as links,
        (select count(*) from batch_emails where batch_no = ${batchNo})::int as emails,
        (select count(*) from batch_publications where batch_no = ${batchNo})::int as publishes
      `) as unknown as [Record<string, number>];

    // Notices naming the batch, and any naming one of its orders, before the rows go.
    const orderNos = (await tx<Row[]>`select order_no from orders where batch_no = ${batchNo}`).map(
      (r) => r["order_no"] as string,
    );
    for (const no of orderNos) await forgetNotices(tx, no);
    await forgetNotices(tx, batchNo);

    await tx`delete from orders where batch_no = ${batchNo}`;
    await tx`delete from batches where batch_no = ${batchNo}`;

    await audit(tx, {
      actor: user.fullName,
      action: "Deleted batch",
      record: batchNo,
      oldValue:
        `${batch.status as string} · ${counts["orders"]} orders, ` +
        `${counts["collections"]} collections, ${counts["coupons"]} coupons, ` +
        `${counts["emails"]} email records`,
      newValue: "Deleted",
    });
    return counts;
  });
}

export async function createBatch({ batch }: CreateBatchInput) {
  const user = await requirePermission("batches.manage");
  return mutate(user, async (tx): Promise<DailyMilkBatch> => {
    if (batch.saleableLitres > batch.producedLitres)
      throw new AppError("Saleable litres cannot exceed produced litres.");
    if (batch.minOrder > batch.maxOrder)
      throw new AppError("Minimum order cannot be above the maximum.");

    // The schedule has to describe a day that can actually happen. The form keeps these in step
    // as they are chosen, but it is the client, so the rules are settled here.
    const produced = new Date(batch.productionDate);
    const cutoff = new Date(batch.bookingCutoff);
    const delivery = new Date(batch.deliveryDate);
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    if (produced > endOfToday) throw new AppError("The production date can't be in the future.");
    if (delivery < startOfDay(produced))
      throw new AppError("Delivery can't be before the milk was produced.");
    if (cutoff <= new Date())
      throw new AppError("Bookings would already be closed. Choose a later cut-off.");
    if (cutoff > delivery)
      throw new AppError("Bookings must close before the milk is handed over.");

    // Checked before anything is written, so a delivery point that isn't on this system gives a
    // plain answer instead of a foreign key violation reported as "a record that doesn't exist".
    // An empty list is already refused by the schema (deliveryPoints is .min(1)).
    const points = [...new Set(batch.deliveryPoints)];
    const known = await tx<Row[]>`
      select id, active from delivery_points where id = any(${points}::text[])`;
    const missing = points.filter((id) => !known.some((p) => p.id === id));
    if (missing.length) {
      throw new AppError(
        `No delivery point exists for ${missing.join(", ")}. Add it under Delivery points, then try again.`,
      );
    }
    const inactive = known.filter((p) => !p.active).map((p) => p.id as string);
    if (inactive.length) {
      throw new AppError(`${inactive.join(", ")} is no longer active. Choose another point.`);
    }

    await lock(tx, LOCK_BATCH_NO);
    const [{ next }] = (await tx<Row[]>`
      select coalesce(max(substring(batch_no from '^BATCH-([0-9]+)$')::int), 2400) + 1 as next
      from batches`) as unknown as [{ next: number }];
    const batchNo = `BATCH-${next}`;

    await tx`insert into batches ${tx({
      batch_no: batchNo,
      production_date: batch.productionDate,
      product: batch.product,
      produced_litres: batch.producedLitres,
      saleable_litres: batch.saleableLitres,
      rate_per_litre: batch.ratePerLitre,
      min_order: batch.minOrder,
      max_order: batch.maxOrder,
      employee_cap: batch.employeeCap,
      booking_cutoff: batch.bookingCutoff,
      delivery_date: batch.deliveryDate,
      delivery_window: batch.deliveryWindow,
      note: batch.note,
      status: "Draft",
      audience: batch.audience,
    })}`;
    await tx`insert into batch_delivery_points ${tx(
      points.map((id, position) => ({ batch_no: batchNo, delivery_point_id: id, position })),
    )}`;

    // The chosen recipients, filtered through the directory on the way in: an id that isn't an
    // active employee is simply not stored, so it can't turn into a recipient later.
    if (batch.audience === "selected") {
      const chosen = [...new Set(batch.recipientIds)];
      if (!chosen.length) {
        throw new AppError("Choose who gets the email, or set it to go to all employees.");
      }
      const known = await tx<Row[]>`
        select id from employees
        where id = any(${chosen}::text[]) and active and deleted_at is null`;
      if (!known.length) {
        throw new AppError("None of the people chosen are active in the Employee Database.");
      }
      await tx`insert into batch_recipients ${tx(
        known.map((e) => ({ batch_no: batchNo, employee_id: e.id as string })),
      )}`;
    }

    await audit(tx, {
      actor: user.fullName,
      action: "Created batch",
      record: batchNo,
      oldValue: "—",
      newValue: "Draft",
    });
    return {
      ...batch,
      deliveryPoints: points,
      batchNo,
      status: "Draft",
      bookedLitres: 0,
      recipientIds: batch.audience === "selected" ? [...new Set(batch.recipientIds)] : [],
    };
  });
}

// ---------------------------------------------------------------------------
// Orders

export async function confirmOrder(input: ConfirmOrderInput) {
  // Anyone signed in books for themselves; the employee ID comes from the session.
  const user = await requirePermission("orders.book");
  return mutate(user, async (tx): Promise<Order> => {
    // Locking the batch row serialises bookings, so stock can never be oversold.
    const [batch] = await tx<
      Row[]
    >`select * from batches where batch_no = ${input.batchNo} for update`;
    if (!batch || batch.status !== "Active")
      throw new AppError("Booking isn't open for this batch right now.");
    if (new Date(batch.booking_cutoff).getTime() < Date.now()) {
      throw new AppError("Bookings closed at the cut-off time for today.");
    }

    const [employee] = await tx<Row[]>`select active from employees where id = ${user.employeeId}`;
    if (!employee?.active)
      throw new AppError("Your employee record is inactive, so you can't book milk.");

    const minAllowed = Number(batch.min_order);
    const maxAllowed = Math.min(batch.max_order, batch.employee_cap);
    if (input.litres < minAllowed || input.litres > maxAllowed) {
      throw new AppError(`Order between ${minAllowed} and ${maxAllowed} L.`);
    }

    // Employees collect only at Baitul Hossain Building (AGI).
    const [point] = await tx<Row[]>`
      select name from delivery_points
      where id = ${input.deliveryPointId} and active`;
    if (!point || !isEmployeePickupPoint(point.name as string)) {
      throw new AppError("Employee orders are collected at Baitul Hossain Building.");
    }

    const [{ booked }] = (await tx<Row[]>`
      select coalesce(sum(litres), 0)::float8 as booked from orders
      where batch_no = ${input.batchNo} and status <> 'Cancelled'`) as unknown as [
      { booked: number },
    ];
    const remaining = Math.max(0, batch.saleable_litres - booked);
    if (remaining < input.litres) {
      throw new AppError(`Only ${remaining} L are left — lower your quantity and try again.`);
    }

    const [row] = await tx<Row[]>`
      insert into orders (order_no, employee_id, batch_no, litres, rate, delivery_point_id,
                          status, payment_method, collection_time)
      values ('ORD-' || nextval('order_no_seq'), ${user.employeeId}, ${input.batchNo}, ${input.litres},
              ${batch.rate_per_litre}, ${input.deliveryPointId}, 'Pending', ${input.paymentMethod},
              ${input.collectionTime})
      returning *`;
    const order = toOrder(row);

    await audit(tx, {
      actor: user.fullName,
      action: "Placed order request",
      record: order.orderNo,
      oldValue: "—",
      newValue: `${input.litres} L`,
    });
    await notify(tx, {
      kind: "OrderRequest",
      audience: "Head Office Coordinator",
      title: `New order request ${order.orderNo}`,
      body: `${input.litres} L requested for ${batch.delivery_window} — waiting for your confirmation.`,
    });
    return order;
  });
}

/**
 * Confirming an order request: Pending becomes Confirmed.
 *
 * An order moves in three steps, each one the coordinator's: confirm the request, record the
 * payment, then hand the milk over. Confirming makes the amount due in Collections (anything past
 * Pending is payable); delivering is a separate act, `deliverOrder`, offered once it is paid.
 */
export async function approveOrder({ orderNo }: OrderActionInput) {
  const user = await requirePermission("orders.manage");
  return mutate(user, async (tx) => {
    const order = await lockOrder(tx, orderNo);
    if (order.status !== "Pending") return;
    await tx`update orders set status = 'Confirmed', updated_at = now() where order_no = ${orderNo}`;
    await audit(tx, {
      actor: user.fullName,
      action: "Confirmed order request",
      record: orderNo,
      oldValue: "Pending",
      newValue: "Confirmed",
    });
    await notify(tx, {
      kind: "OrderConfirmed",
      audience: "Employee",
      recipient: order.employee_id,
      title: `Order ${orderNo} confirmed`,
      body: `${order.litres} L confirmed by the head office coordinator. Pay at collection.`,
    });
  });
}

/**
 * Handing a paid order over: Confirmed becomes Delivered, and the handover is recorded as a
 * delivery coupon. Refused until the order is paid in full, so milk can't leave unpaid.
 */
export async function deliverOrder({ orderNo }: OrderActionInput) {
  const user = await requirePermission("orders.manage");
  return mutate(user, async (tx): Promise<boolean> => {
    const order = await lockOrder(tx, orderNo);
    if (order.status === "Delivered") return true;
    if (order.status !== "Confirmed") {
      throw new AppError(`${orderNo} has to be confirmed before it can be delivered.`);
    }
    const [payment] = await tx<Row[]>`
      select status from collections where order_no = ${orderNo}`;
    if (payment?.["status"] !== "Paid") {
      throw new AppError(`${orderNo} has to be paid in full before it can be delivered.`);
    }
    await tx`update orders set status = 'Delivered', updated_at = now() where order_no = ${orderNo}`;

    // The person and the point as they stand now, copied onto the coupon: a coupon is a record of
    // a handover, so it has to keep saying who collected what even if the directory changes later.
    const [detail] = await tx<Row[]>`
      select coalesce(e.name, o.guest_name) as employee_name,
             coalesce(e.phone, o.guest_phone) as phone, p.name as point_name, p.address
      from orders o
      left join employees e on e.id = o.employee_id
      left join delivery_points p on p.id = o.delivery_point_id
      where o.order_no = ${orderNo}`;

    // Guarded on the order rather than by `on conflict`: delivery_records is keyed by coupon_no,
    // so the constraint that would catch a repeat does not exist. Confirming already returns early
    // unless the order is Pending, which makes a second coupon unreachable in practice; this makes
    // it unreachable in fact, including for an order the old Fulfillment screen already handed
    // over.
    await tx`
      insert into delivery_records (coupon_no, order_no, recipient_name, contact, date_time,
                                    location, floor, quantity, receiver_name, remarks)
      select 'DC-' || nextval('coupon_no_seq'), ${orderNo},
             ${(detail?.["employee_name"] as string) || (order.employee_id as string)}, ${(detail?.["phone"] as string) || "—"}, now(),
             ${(detail?.["point_name"] as string) || "—"},
             ${(detail?.["address"] as string) || ""},
             ${order.litres}, ${(detail?.["employee_name"] as string) || (order.employee_id as string)},
             ${`Delivered by ${user.fullName}`}
      where not exists (select 1 from delivery_records where order_no = ${orderNo})`;

    await audit(tx, {
      actor: user.fullName,
      action: "Delivered order",
      record: orderNo,
      oldValue: "Confirmed",
      newValue: "Delivered",
    });
    // No "delivered" notification kind exists (the column's check lists them), so this goes out
    // as the confirmation kind with its own title.
    await notify(tx, {
      kind: "OrderConfirmed",
      audience: "Employee",
      recipient: order.employee_id,
      title: `Order ${orderNo} delivered`,
      body: `${order.litres} L handed over. Thank you.`,
    });
    return true;
  });
}

/**
 * Deletes one order and everything hanging off it. Super Admin only.
 *
 * Distinct from cancelling, which is the ordinary way to stop an order: a cancelled order stays on
 * the record, keeps its number and still reconciles. This removes it, and is for a record that
 * should not have existed -- a duplicate, a test, a booking made against the wrong person.
 *
 * The collection, the delivery coupon and any cancellation request go with it by cascade, because
 * each is about this order and means nothing without it. The batch, the employee and every other
 * order are untouched: nothing here is keyed on anything but this order number.
 */
export async function deleteOrder({ orderNo }: OrderActionInput) {
  const user = await requirePermission("orders.delete");
  return mutate(user, async (tx) => {
    const [order] = await tx<Row[]>`
      select o.order_no, o.batch_no, o.employee_id, o.litres, o.amount, o.status,
             (select count(*) from collections c where c.order_no = o.order_no)::int as collections,
             (select coalesce(sum(c.amount_collected), 0) from collections c
               where c.order_no = o.order_no) as collected,
             (select count(*) from delivery_records d where d.order_no = o.order_no)::int as coupons,
             (select count(*) from cancellation_requests r
               where r.order_no = o.order_no)::int as requests
      from orders o where o.order_no = ${orderNo} for update`;
    if (!order) throw new AppError(`Order ${orderNo} doesn't exist.`);

    await forgetNotices(tx, orderNo);
    await tx`delete from orders where order_no = ${orderNo}`;

    await audit(tx, {
      actor: user.fullName,
      action: "Deleted order",
      record: orderNo,
      oldValue:
        `${order["status"] as string} · ${Number(order["litres"])} L, ${taka(Number(order["amount"]))} · ` +
        `${order["collections"]} collection(s) totalling ${taka(Number(order["collected"]))}, ` +
        `${order["coupons"]} coupon(s)`,
      newValue: "Deleted",
    });
    return {
      collections: Number(order["collections"]),
      collected: Number(order["collected"]),
      coupons: Number(order["coupons"]),
      requests: Number(order["requests"]),
    };
  });
}

export async function cancelOrder({ orderNo, reason }: OrderReasonInput) {
  const user = await requirePermission("orders.manage");
  return mutate(user, async (tx) => {
    const order = await lockOrder(tx, orderNo);
    if (order.status === "Cancelled") return;
    await tx`update orders set status = 'Cancelled', updated_at = now() where order_no = ${orderNo}`;
    await audit(tx, {
      actor: user.fullName,
      action: `Cancelled order — ${reason}`,
      record: orderNo,
      oldValue: order.status,
      newValue: "Cancelled",
    });
    await notify(tx, {
      kind: "OrderCancelled",
      audience: "Employee",
      recipient: order.employee_id,
      title: `Order ${orderNo} cancelled`,
      body: `Reason: ${reason}. The litres are back in the pool.`,
    });
  });
}

export async function requestCancellation({ orderNo }: OrderActionInput) {
  const user = await requirePermission("orders.book");
  const outcome = await mutate(user, async (tx) => {
    const order = await lockOrder(tx, orderNo);
    if (order.employee_id !== user.employeeId)
      throw new AppError("You can only cancel your own orders.");
    if (order.status === "CancellationRequested" || order.status === "Cancelled") return null;
    const [pending] = await tx<Row[]>`
      select 1 from cancellation_requests where order_no = ${orderNo} and status = 'Pending'`;
    if (pending) return null;

    const [batch] = await tx<Row[]>`
      select delivery_date, delivery_window from batches where batch_no = ${order.batch_no}`;
    const details = {
      litres: order.litres as number,
      batchNo: order.batch_no as string,
      deliveryDate: batch?.delivery_date as Date | undefined,
      deliveryWindow: (batch?.delivery_window as string | undefined) ?? "",
    };

    // Head office hasn't confirmed it yet, so there is nothing for them to approve: the order is
    // cancelled on the spot and its litres go back to the batch. Only a confirmed order -- one
    // head office has already planned for -- needs the coordinator's say.
    if (order.status === "Pending") {
      await tx`update orders set status = 'Cancelled', updated_at = now() where order_no = ${orderNo}`;
      await audit(tx, {
        actor: user.fullName,
        action: "Cancelled own order before confirmation",
        record: orderNo,
        oldValue: order.status,
        newValue: "Cancelled",
      });
      await notify(tx, {
        kind: "OrderCancelled",
        audience: "Head Office Coordinator",
        title: `Order ${orderNo} cancelled`,
        body: `${user.fullName} cancelled ${order.litres} L before it was confirmed.`,
      });
      return { kind: "cancelled" as const, requestNo: null, ...details };
    }

    const [request] = await tx<Row[]>`
      insert into cancellation_requests (request_no, order_no, employee_id)
      values ('CR-' || nextval('cancellation_request_no_seq'), ${orderNo}, ${order.employee_id})
      returning request_no`;
    await tx`update orders set status = 'CancellationRequested', updated_at = now() where order_no = ${orderNo}`;

    await audit(tx, {
      actor: user.fullName,
      action: `Requested order cancellation (${request.request_no})`,
      record: orderNo,
      oldValue: order.status,
      newValue: "Cancellation requested",
    });
    await notify(tx, {
      kind: "CancellationRequested",
      audience: "Head Office Coordinator",
      title: `Cancellation request ${request.request_no}`,
      body: `Order ${orderNo} (${order.litres} L) — waiting for your approval.`,
    });

    return {
      kind: "requested" as const,
      ...details,
      requestNo: request.request_no as string,
    };
  });

  // Committed, so the request stands whatever the mail server says. The address comes from the
  // session, never from the client.
  const made = outcome.result;
  if (made && user.companyMail) {
    const when = made.deliveryDate
      ? `${new Date(made.deliveryDate).toLocaleDateString("en-GB", {
          timeZone: "Asia/Dhaka",
          dateStyle: "medium",
        })}${made.deliveryWindow ? `, ${made.deliveryWindow}` : ""}`
      : "";
    const orderLine = `Order: <strong>${escapeHtml(orderNo)}</strong> &middot; ${made.litres} L
         &middot; Batch ${escapeHtml(made.batchNo)}${when ? `<br>Delivery: ${escapeHtml(when)}` : ""}`;
    const mail =
      made.kind === "cancelled"
        ? {
            subject: `Your order ${orderNo} is cancelled`,
            template: "order_cancelled_by_employee",
            heading: "Order cancelled",
            body: `<p>Dear ${escapeHtml(user.fullName)},</p>
         <p>Your order has been cancelled successfully.</p>
         <p>${orderLine}</p>
         <p>It hadn't been confirmed yet, so it was cancelled straight away and you don't need to
         do anything else.</p>`,
          }
        : {
            subject: `Your cancellation request for order ${orderNo} is submitted`,
            template: "order_cancellation_requested",
            heading: "Cancellation request submitted",
            body: `<p>Dear ${escapeHtml(user.fullName)},</p>
         <p>Your order cancellation request has been submitted successfully.</p>
         <p>Request: <strong>${escapeHtml(made.requestNo ?? "")}</strong><br>
         ${orderLine}</p>
         <p>The head office coordinator will review it. We'll let you know once it's approved;
         until then the order stays booked.</p>`,
          };
    void sendMail({
      to: user.companyMail,
      subject: mail.subject,
      template: mail.template,
      html: layout(mail.heading, mail.body),
    }).catch((error: unknown) => console.error("[mail] cancellation receipt failed", error));
  }
  return { ...outcome, result: undefined };
}

export async function approveCancellation({ orderNo }: OrderActionInput) {
  const user = await requirePermission("orders.manage");
  return mutate(user, async (tx) => {
    const order = await lockOrder(tx, orderNo);
    const [request] = await tx<Row[]>`
      update cancellation_requests
      set status = 'Approved', decided_at = now(), decided_by = ${user.fullName}
      where order_no = ${orderNo} and status = 'Pending'
      returning request_no`;
    if (!request) return;
    await tx`update orders set status = 'Cancelled', updated_at = now() where order_no = ${orderNo}`;
    await audit(tx, {
      actor: user.fullName,
      action: `Approved cancellation request ${request.request_no}`,
      record: orderNo,
      oldValue: "Cancellation requested",
      newValue: "Cancelled",
    });
    await notify(tx, {
      kind: "CancellationApproved",
      audience: "Employee",
      recipient: order.employee_id,
      title: `Order ${orderNo} cancelled`,
      body: "Your order cancellation has been approved.",
    });
  });
}

export async function rejectCancellation({ orderNo, reason }: OrderReasonInput) {
  const user = await requirePermission("orders.manage");
  return mutate(user, async (tx) => {
    const order = await lockOrder(tx, orderNo);
    const [request] = await tx<Row[]>`
      update cancellation_requests
      set status = 'Rejected', decided_at = now(), decided_by = ${user.fullName}, rejection_reason = ${reason}
      where order_no = ${orderNo} and status = 'Pending'
      returning request_no`;
    if (!request) return;
    await tx`update orders set status = 'Confirmed', updated_at = now() where order_no = ${orderNo}`;
    await audit(tx, {
      actor: user.fullName,
      action: `Rejected cancellation request ${request.request_no} — ${reason}`,
      record: orderNo,
      oldValue: "Cancellation requested",
      newValue: "Confirmed",
    });
    await notify(tx, {
      kind: "CancellationRejected",
      audience: "Employee",
      recipient: order.employee_id,
      title: `Cancellation rejected for ${orderNo}`,
      body: `Reason: ${reason}. Your order stays confirmed.`,
    });
  });
}

export async function updateOrder({ orderNo, patch, reason }: UpdateOrderInput) {
  const user = await requirePermission("orders.manage");
  return mutate(user, async (tx) => {
    const order = await lockOrder(tx, orderNo);
    const nextLitres = patch.litres ?? order.litres;
    const nextStatus = patch.status ?? order.status;

    if (nextLitres !== order.litres) {
      const [batch] = await tx<
        Row[]
      >`select saleable_litres from batches where batch_no = ${order.batch_no} for update`;
      const [{ others }] = (await tx<Row[]>`
        select coalesce(sum(litres), 0)::float8 as others from orders
        where batch_no = ${order.batch_no} and status <> 'Cancelled' and order_no <> ${orderNo}`) as unknown as [
        { others: number },
      ];
      const available = batch.saleable_litres - others;
      if (nextStatus !== "Cancelled" && nextLitres > available) {
        throw new AppError(`Only ${Math.max(0, available)} L are available for this order.`);
      }
    }

    await tx`
      update orders set litres = ${nextLitres}, status = ${nextStatus}, updated_at = now()
      where order_no = ${orderNo}`;
    await audit(tx, {
      actor: user.fullName,
      action: `Adjusted order — ${reason}`,
      record: orderNo,
      oldValue: `${order.litres} L / ${order.status}`,
      newValue: `${nextLitres} L / ${nextStatus}`,
    });
    if (patch.status === "OutForDelivery") {
      await notify(tx, {
        kind: "OutForDelivery",
        audience: "Employee",
        recipient: order.employee_id,
        title: `Order ${orderNo} is on the way`,
        body: "Your milk has left the store — please collect it from your delivery point.",
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Fulfillment and collections

export async function addDeliveryRecord(record: DeliveryRecordInput) {
  const user = await requirePermission("orders.manage");
  return mutate(user, async (tx): Promise<DeliveryRecord> => {
    const [row] = await tx<Row[]>`
      insert into delivery_records (coupon_no, order_no, recipient_name, contact, date_time,
                                    location, floor, quantity, receiver_name, remarks)
      values ('DC-' || nextval('coupon_no_seq'), ${record.orderNo}, ${record.recipientName}, ${record.contact},
              ${record.dateTime}, ${record.location}, ${record.floor}, ${record.quantity},
              ${record.receiverName}, ${record.remarks})
      returning *`;
    return toDeliveryRecord(row);
  });
}

const taka = (n: number) => `৳${Math.round(n).toLocaleString("en-IN")}`;

export async function upsertCollection(record: CollectionInput) {
  const user = await requirePermission("collections.manage");
  return mutate(user, async (tx) => {
    // The amount due always comes from the order itself, never from the client.
    const order = await lockOrder(tx, record.orderNo);
    const due = Number(order.amount);
    if (record.amountCollected > due)
      throw new AppError(`Collected amount can't exceed ${taka(due)}.`);
    const status =
      record.amountCollected === 0 ? "Unpaid" : record.amountCollected >= due ? "Paid" : "Partial";
    const [previous] = await tx<
      Row[]
    >`select amount_collected from collections where order_no = ${record.orderNo}`;

    await tx`
      insert into collections (order_no, amount_due, amount_collected, method, reference, status,
                               collector_name, date, updated_at)
      values (${record.orderNo}, ${due}, ${record.amountCollected}, ${record.method}, ${record.reference},
              ${status}, ${user.fullName}, ${record.date}, now())
      on conflict (order_no) do update set
        amount_due = excluded.amount_due,
        amount_collected = excluded.amount_collected,
        method = excluded.method,
        reference = excluded.reference,
        status = excluded.status,
        collector_name = excluded.collector_name,
        date = excluded.date,
        updated_at = now()`;

    await audit(tx, {
      actor: user.fullName,
      action: `Recorded payment — ${record.method}`,
      record: record.orderNo,
      oldValue: taka(Number(previous?.amount_collected ?? 0)),
      newValue: taka(record.amountCollected),
    });
    if (status !== "Paid") {
      await notify(tx, {
        kind: "PaymentDue",
        audience: "Head Office Coordinator",
        title: `Payment outstanding on ${record.orderNo}`,
        body: `${taka(due - record.amountCollected)} still to be collected.`,
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Notifications

export async function markNotificationsRead() {
  const user = await requireUser();
  const audiences = audiencesFor(user.roles);
  return mutate(user, async (tx) => {
    await tx`
      insert into notification_reads (notification_id, employee_id)
      select n.id, ${user.employeeId} from notifications n
      where n.audience = any(${audiences})
        and (n.recipient_employee_id is null or n.recipient_employee_id = ${user.employeeId})
      on conflict do nothing`;
  });
}

// ---------------------------------------------------------------------------
// Employees (the roster; sign-in accounts are managed in the account console)

export async function saveEmployee({ employee, isNew }: SaveEmployeeInput) {
  const user = await requirePermission("roster.manage");
  const outcome = await mutate(user, async (tx): Promise<Employee> => {
    if (!employee.name.trim()) throw new AppError("The employee needs a name.");

    // Two people in the directory genuinely share one address, so a repeat is not by itself an
    // error. What can't be shared is an address someone signs in with: it is their identity at
    // the door and where a password reset is sent.
    if (employee.companyEmail) {
      const [taken] = await tx<Row[]>`
        select id from employees
        where lower(company_email) = lower(${employee.companyEmail})
          and id <> ${employee.id} and account_status is not null and deleted_at is null`;
      if (taken) {
        throw new AppError(`${employee.companyEmail} is the sign-in address for ${taken.id}.`);
      }
    }

    if (isNew) {
      await lock(tx, LOCK_EMPLOYEE_ID);
      // Directory entries are keyed by the company's own employee ID, which is what the file
      // supplies and what everyone already knows themselves by. An ID typed on the form is used
      // as given; only when one isn't offered does the system fall back to minting an EMP- one.
      const typed = employee.id.trim();
      if (typed) {
        // Checked here rather than left to the column constraint, which can only answer "some
        // values are outside the allowed range" -- a message that names neither the field nor the
        // rule, and reads like the system is broken rather than like the ID needs fixing.
        if (!/^[A-Za-z0-9._/-]{1,32}$/.test(typed)) {
          throw new AppError(
            `"${typed}" can't be used as an Employee ID. Use letters, digits, and . _ - / only, with no spaces.`,
          );
        }
        // Every row holding this ID, deleted or not -- because the primary key counts them all,
        // and looking only at the living ones is what let a deleted row pass this check and then
        // fail the insert with "That record already exists".
        const [holder] = await tx<Row[]>`
          select id, name, deleted_at from employees
          where lower(id) = lower(${typed}) for update`;
        if (holder && !holder["deleted_at"]) {
          throw new AppError(
            `Employee ID ${typed} already belongs to ${holder["name"] as string}. Use a different ID, or edit that record instead.`,
          );
        }
        // Deleted, but still sitting on the ID. Adding the person back is precisely what the
        // admin is asking for, so the ID is freed here rather than refused.
        if (holder) await releaseDeletedId(tx, holder["id"] as string, user.fullName);
      }
      const [{ next }] = (await tx<Row[]>`
        select coalesce(max(substring(id from '^EMP-([0-9]+)$')::int), 1000) + 1 as next
        from employees`) as unknown as [{ next: number }];
      const newId = typed || `EMP-${next}`;
      if (employee.businessUnitCode) {
        const [unit] = await tx<Row[]>`
          select code from business_units where code = ${employee.businessUnitCode}`;
        if (!unit) {
          throw new AppError(`${employee.businessUnitCode} isn't one of the business units.`);
        }
      }
      const [row] = await tx<Row[]>`
        insert into employees (id, name, company_email, phone, department, designation, site,
                               floor_no, business_unit_code, active)
        values (${newId}, ${employee.name}, ${employee.companyEmail}, ${employee.phone},
                ${employee.department}, ${employee.designation}, ${employee.site},
                ${employee.floorNo || null}, ${employee.businessUnitCode || null},
                ${employee.active})
        returning *`;
      // Being in the directory is what makes someone bookable: it is this role that lets the link
      // mailed on publish open a booking session and place an order in their name. It grants no
      // sign-in, which needs account_status (migration 0002).
      await tx`
        insert into user_roles (employee_id, role, granted_by)
        values (${newId}, 'employee', ${user.fullName})
        on conflict do nothing`;
      await audit(tx, {
        actor: user.fullName,
        action: "Added employee",
        record: row.id,
        oldValue: "—",
        newValue: employee.name,
      });
      return toEmployee(row);
    }

    // Correcting the Employee ID. Held apart from the rest of the update because it is the key
    // every other table names: ten foreign keys follow it by cascade and, since migration 0017,
    // so do orders, cancellation requests and booking links. The rename and the edit happen in
    // one transaction, so the record and its history move together or not at all.
    const renameTo = (employee.newId ?? "").trim();
    if (renameTo && renameTo.toLowerCase() !== employee.id.toLowerCase()) {
      if (!hasPermission(user.roles, "employee_id.change")) {
        throw new AppError("Only a Super Admin can change an Employee ID.");
      }
      if (!/^[A-Za-z0-9._/-]{1,32}$/.test(renameTo)) {
        throw new AppError(
          `"${renameTo}" can't be used as an Employee ID. Use letters, digits, and . _ - / only, with no spaces.`,
        );
      }
      // Same reasoning as the add path: the primary key does not exclude deleted rows, so nor
      // can the check that stands in front of it.
      const [holder] = await tx<Row[]>`
        select id, name, deleted_at from employees
        where lower(id) = lower(${renameTo}) for update`;
      if (holder && !holder["deleted_at"]) {
        throw new AppError(
          `Employee ID ${renameTo} already belongs to ${holder["name"] as string}.`,
        );
      }
      if (holder) await releaseDeletedId(tx, holder["id"] as string, user.fullName);
      await tx`update employees set id = ${renameTo}, updated_at = now() where id = ${employee.id}`;
      await audit(tx, {
        actor: user.fullName,
        action: "Changed Employee ID",
        record: renameTo,
        oldValue: employee.id,
        newValue: renameTo,
      });
    }
    const rowId = renameTo || employee.id;

    const [row] = await tx<Row[]>`
      update employees set
        name = ${employee.name}, company_email = ${employee.companyEmail}, phone = ${employee.phone},
        department = ${employee.department}, designation = ${employee.designation},
        site = ${employee.site}, floor_no = ${employee.floorNo || null},
        business_unit_code = ${employee.businessUnitCode || null}, active = ${employee.active},
        updated_at = now()
      where id = ${rowId}
      returning *`;
    if (!row) throw new AppError(`Employee ${employee.id} doesn't exist.`);
    await audit(tx, {
      actor: user.fullName,
      action: "Edited employee",
      record: rowId,
      oldValue: "Previous details",
      newValue: employee.name,
    });
    return toEmployee(row);
  });
  // Someone added, or given an address, while a batch is open gets its booking email now.
  mailLatecomersInBackground();
  return outcome;
}

/**
 * Removes someone from the Employee Database.
 *
 * "Delete" means gone from the directory: off every list, never emailed when a batch is
 * published, and unable to sign in or open a booking link. It always succeeds, whether or not the
 * person had an account or has been ordering milk for a year.
 *
 * How the row goes depends on whether anything still points at it. With nothing attached, the row
 * is deleted outright. With orders attached it is retained and marked deleted instead, because
 * `orders.employee_id` is `on delete restrict` and for good reason: batch reconciliation,
 * collections and the revenue reports all read those orders, and an order whose subject had been
 * erased would take a hole in the day's figures with it. Migration 0005 set this up -- a deleted
 * account keeps its row as a historical record that orders stay attached to. A retained row is
 * not in the directory in any sense a user can see; it exists so the books still add up.
 *
 * Either way the account is ended with it: roles revoked, sessions killed, booking links
 * withdrawn, password removed, and the address freed so it can be used again.
 */
export async function deleteEmployee({ id }: EmployeeIdInput) {
  const user = await requirePermission("roster.manage");
  return mutate(user, async (tx) => {
    const [employee] = await tx<Row[]>`
      select id, name, company_email, account_status, deleted_at
      from employees where id = ${id} for update`;
    if (!employee) throw new AppError(`Employee ${id} doesn't exist.`);
    if (employee.deleted_at) throw new AppError(`${employee.name} has already been deleted.`);
    if (id === user.employeeId) throw new AppError("You can't delete yourself.");

    // The one refusal that stays. Roster management is a System Admin's and a Super Admin's to
    // use on the directory; it is not a way around the seniority rules for accounts, which is
    // what deleting the row of somebody who outranks you would be.
    const heldRoles = (
      await tx<Row[]>`
        select role from user_roles where employee_id = ${id} and revoked_at is null`
    )
      .map((r) => r.role as string)
      .filter(isRoleValue);
    if (heldRoles.length && !canManageAccount(user.roles, heldRoles)) {
      throw new AppError(
        `${employee.name} holds ${heldRoles.map((r) => ROLE_LABEL[r]).join(", ")}, which is above what you can manage.`,
      );
    }

    // Whatever the person is holding stops working now, on either path.
    await tx`update user_roles set revoked_at = now(), revoked_by = ${user.fullName}
             where employee_id = ${id} and revoked_at is null`;
    await tx`update sessions set revoked_at = now()
             where employee_id = ${id} and revoked_at is null`;
    await tx`update booking_links set revoked_at = now()
             where employee_id = ${id} and revoked_at is null`;

    // Before anything moves. The mail records copied their name and address at send time, so
    // erasing the employee has to reach those too, or the person is still in the system one
    // screen further in. It has to happen first: renaming the row cascades `employee_id` to the
    // tombstone, and this would then match nothing. The rows stay -- a send that went out did go
    // out, and the counts it feeds still have to add up -- but they no longer say who to.
    await tx`
      update batch_emails
      set employee_name = 'Deleted employee', employee_ref = '', to_address = '',
          department = '', designation = '', phone = '', location = ''
      where employee_id = ${id}`;
    await tx`
      update mail_campaign_recipients
      set employee_name = 'Deleted employee', employee_ref = '', to_address = '',
          department = '', designation = '', business_unit = '', location = ''
      where employee_id = ${id}`;

    const [attached] = await tx<Row[]>`
      select exists (select 1 from orders where employee_id = ${id})
          or exists (select 1 from cancellation_requests where employee_id = ${id}) as any_orders`;

    if (attached?.any_orders) {
      // Their orders are the reason the row cannot simply go: reconciliation, collections and the
      // revenue reports all read them, and `orders.employee_id` is `on delete restrict` to say so.
      // What stays is a ledger entry, not a person.
      //
      // Everything that identifies them is cleared, and the row is renamed off their Employee ID
      // so it is free again straight away. That was the bug: the retained row kept the ID, and
      // kept their name, phone, department and designation with it, so adding the same person
      // back was refused by a record that was supposed to be deleted -- and refused only on
      // saving, because the form's own check reads the directory, which hides deleted rows.
      //
      // `seq` is the row's own identity and never repeats, so the tombstone is unique without
      // being derived from anything about them.
      await tx`
        update employees set
          id = 'DEL-' || seq::text,
          name = 'Deleted employee',
          company_email = '',
          former_company_email = null,
          phone = '',
          department = '',
          designation = '',
          site = '',
          floor_no = null,
          business_unit_code = null,
          date_of_birth = null,
          deleted_at = now(),
          deleted_by = ${user.fullName},
          account_status = null,
          password_hash = null,
          active = false,
          updated_at = now()
        where id = ${id}`;
    } else {
      await tx`delete from employees where id = ${id}`;
    }

    await audit(tx, {
      actor: user.fullName,
      action: "Deleted employee",
      record: id,
      oldValue: employee.name as string,
      newValue: attached?.any_orders ? "Deleted (order history kept)" : "Deleted",
    });
    return { retainedForHistory: !!attached?.any_orders };
  });
}

export async function setEmployeeActive({ id, active }: EmployeeActiveInput) {
  const user = await requirePermission("roster.manage");
  const outcome = await mutate(user, async (tx) => {
    const [employee] = await tx<Row[]>`select active from employees where id = ${id} for update`;
    if (!employee) throw new AppError(`Employee ${id} doesn't exist.`);
    if (employee.active === active) return;
    await tx`update employees set active = ${active}, updated_at = now() where id = ${id}`;
    await audit(tx, {
      actor: user.fullName,
      action: active ? "Activated employee" : "Deactivated employee",
      record: id,
      oldValue: active ? "Inactive" : "Active",
      newValue: active ? "Active" : "Inactive",
    });
  });
  // Switched on while a batch is open: they get its booking email now rather than never.
  if (active) mailLatecomersInBackground();
  return outcome;
}

// ---------------------------------------------------------------------------
// Delivery points

export async function saveDeliveryPoint({ point, isNew }: SaveDeliveryPointInput) {
  const user = await requirePermission("delivery_points.manage");
  return mutate(user, async (tx): Promise<DeliveryPoint> => {
    if (isNew) {
      await lock(tx, LOCK_DELIVERY_POINT_ID);
      const slug =
        point.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "point";
      const base = `dp-${slug}`;
      const existing = new Set(
        (
          await tx<
            Row[]
          >`select id from delivery_points where id = ${base} or id like ${`${base}-%`}`
        ).map((r) => r.id),
      );
      let id = base;
      for (let n = 2; existing.has(id); n++) id = `${base}-${n}`;

      const [row] = await tx<Row[]>`
        insert into delivery_points (id, name, address, coordinator_name, active)
        values (${id}, ${point.name}, ${point.address}, ${point.coordinatorName}, ${point.active})
        returning *`;
      await audit(tx, {
        actor: user.fullName,
        action: "Added delivery point",
        record: id,
        oldValue: "—",
        newValue: point.name,
      });
      return toDeliveryPoint(row);
    }

    const [row] = await tx<Row[]>`
      update delivery_points set
        name = ${point.name}, address = ${point.address}, coordinator_name = ${point.coordinatorName},
        active = ${point.active}, updated_at = now()
      where id = ${point.id}
      returning *`;
    if (!row) throw new AppError(`Delivery point ${point.id} doesn't exist.`);
    await audit(tx, {
      actor: user.fullName,
      action: "Edited delivery point",
      record: point.id,
      oldValue: "Previous details",
      newValue: point.name,
    });
    return toDeliveryPoint(row);
  });
}

export async function setDeliveryPointActive({ id, active }: DeliveryPointActiveInput) {
  const user = await requirePermission("delivery_points.manage");
  return mutate(user, async (tx) => {
    const [point] = await tx<Row[]>`select active from delivery_points where id = ${id} for update`;
    if (!point) throw new AppError(`Delivery point ${id} doesn't exist.`);
    if (point.active === active) return;
    await tx`update delivery_points set active = ${active}, updated_at = now() where id = ${id}`;
    await audit(tx, {
      actor: user.fullName,
      action: active ? "Enabled delivery point" : "Disabled delivery point",
      record: id,
      oldValue: active ? "Inactive" : "Active",
      newValue: active ? "Active" : "Inactive",
    });
  });
}

/**
 * Removes a delivery point for good. Only a point nothing refers to can go: orders and batches
 * keep their pickup point for history and reports, so a point that has been used is refused with
 * a pointer to switching it off instead.
 */
export async function deleteDeliveryPoint({ id }: DeliveryPointIdInput) {
  const user = await requirePermission("delivery_points.manage");
  return mutate(user, async (tx) => {
    const [point] = await tx<Row[]>`select name from delivery_points where id = ${id} for update`;
    if (!point) throw new AppError(`Delivery point ${id} doesn't exist.`);

    const [{ orders, batches }] = (await tx<Row[]>`
      select (select count(*)::int from orders where delivery_point_id = ${id}) as orders,
             (select count(*)::int from batch_delivery_points where delivery_point_id = ${id})
               as batches`) as unknown as [{ orders: number; batches: number }];
    if (orders > 0 || batches > 0) {
      const used = [
        orders ? `${orders} order${orders === 1 ? "" : "s"}` : "",
        batches ? `${batches} batch${batches === 1 ? "" : "es"}` : "",
      ]
        .filter(Boolean)
        .join(" and ");
      throw new AppError(
        `${point.name} can't be deleted: ${used} use it. Switch it off instead to stop it being offered.`,
      );
    }

    await tx`delete from delivery_points where id = ${id}`;
    await audit(tx, {
      actor: user.fullName,
      action: "Deleted delivery point",
      record: id,
      oldValue: point.name,
      newValue: "—",
    });
  });
}

// ---------------------------------------------------------------------------
// Settings

export async function saveSettings({ settings }: SaveSettingsInput) {
  const user = await requirePermission("settings.manage");
  return mutate(user, async (tx) => {
    await tx`
      update app_settings set
        rate_per_litre = ${settings.ratePerLitre}, booking_cutoff = ${settings.bookingCutoff},
        employee_cap = ${settings.employeeCap}, min_order = ${settings.minOrder},
        delivery_window = ${settings.deliveryWindow}, email_alerts = ${settings.emailAlerts},
        sms_alerts = ${settings.smsAlerts}, auto_close = ${settings.autoClose}, terms = ${settings.terms},
        updated_at = now()`;
    await audit(tx, {
      actor: user.fullName,
      action: "Updated system settings",
      record: "SETTINGS",
      oldValue: "Previous defaults",
      newValue: `৳${settings.ratePerLitre}/L, cutoff ${settings.bookingCutoff}, cap ${settings.employeeCap} L`,
    });
  });
}
