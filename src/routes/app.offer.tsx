import { createFileRoute, Link } from "@tanstack/react-router";
import { motion, useReducedMotion } from "framer-motion";
import { Info, MapPin } from "lucide-react";
import { useEffect, useState } from "react";
import { PageHeader, EmptyState } from "@/components/page-header";
import { BatchStatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { useAppData } from "@/context/app-data";
import { countdown, dateShort, taka } from "@/lib/format";
import { isEmployeePickupPoint } from "@/lib/guest-order.schemas";

export const Route = createFileRoute("/app/offer")({
  head: () => ({
    meta: [
      { title: "Today's offer — Anwar Organic" },
      {
        name: "description",
        content: "See today's batch, the live litres remaining and the booking cut-off.",
      },
    ],
  }),
  component: OfferPage,
});

function OfferPage() {
  const { activeBatch, remainingLitres, deliveryPoints, orders, currentEmployee } = useAppData();
  const reduce = useReducedMotion();
  const [, tick] = useState(0);

  useEffect(() => {
    const id = setInterval(() => tick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  if (!activeBatch) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Today's offer" />
        <EmptyState
          title="No batch is open right now"
          hint="The factory publishes the day's milk each morning — check back shortly."
        />
      </div>
    );
  }

  const remaining = remainingLitres(activeBatch.batchNo);
  const left = countdown(activeBatch.bookingCutoff);
  const myOrder = orders.find(
    (o) =>
      o.employeeId === currentEmployee.id &&
      o.batchNo === activeBatch.batchNo &&
      o.status !== "Cancelled",
  );
  const closedReason =
    activeBatch.status === "Paused"
      ? "Bookings are paused by the factory. They'll reopen shortly."
      : activeBatch.status === "Closed"
        ? "This batch is closed. Today's milk has been allocated."
        : !left
          ? "Bookings closed at the cut-off time for today."
          : remaining < activeBatch.minOrder
            ? "Today's batch is sold out — every litre is booked."
            : null;

  const fill = remaining / activeBatch.saleableLitres;

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Today's offer"
        description={`${activeBatch.product} · Batch ${activeBatch.batchNo}`}
        action={<BatchStatusBadge status={activeBatch.status} />}
      />

      <div className="grid gap-6 md:grid-cols-[1fr_auto]">
        <div className="rounded-xl border border-border bg-card p-6">
          <p className="text-sm text-muted-foreground">Litres remaining</p>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="font-display text-6xl font-extrabold">{remaining}</span>
            <span className="text-muted-foreground">of {activeBatch.saleableLitres} L</span>
          </div>
          <div className="mt-5 h-2.5 overflow-hidden rounded-full bg-secondary">
            <motion.div
              className="h-full bg-primary"
              animate={{ width: `${fill * 100}%` }}
              transition={{ duration: reduce ? 0 : 0.6 }}
            />
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-5 text-sm">
            <div>
              <dt className="text-muted-foreground">Price</dt>
              <dd className="mt-1 font-medium">{taka(activeBatch.ratePerLitre)} per litre</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Bookings close in</dt>
              <dd className="mt-1 font-medium tabular-nums">{left ? left.label : "Closed"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Delivery</dt>
              <dd className="mt-1 font-medium">
                {dateShort(activeBatch.deliveryDate)}, {activeBatch.deliveryWindow}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Order size</dt>
              <dd className="mt-1 font-medium">
                {activeBatch.minOrder}–{Math.min(activeBatch.maxOrder, activeBatch.employeeCap)} L
                per person
              </dd>
            </div>
          </dl>
        </div>

        {/* Where to collect is the one thing on this page someone has to act on later, so it is
            the one panel that doesn't look like all the others: a tinted surface, each point on its
            own card, and the operator's note called out rather than trailing off the bottom. */}
        <aside className="rounded-xl border-2 border-primary/25 bg-secondary p-5 md:w-72">
          <h2 className="flex items-center gap-2 font-semibold text-primary-deep">
            <MapPin className="size-4 shrink-0" />
            Collection points
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">Where to pick your milk up.</p>

          <ul className="mt-4 space-y-2.5 text-sm">
            {/* Employees collect only at Baitul Hossain Building, as on Book milk. */}
            {deliveryPoints
              .filter((dp) => dp.active && isEmployeePickupPoint(dp.name))
              .map((dp) => {
                const id = dp.id;
                return (
                  <li key={id} className="rounded-lg border border-border bg-card p-3 shadow-sm">
                    <p className="font-semibold">{dp.name}</p>
                    <p className="mt-0.5 text-muted-foreground">{dp.address}</p>
                    {dp.coordinatorName ? (
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        Ask for {dp.coordinatorName}
                      </p>
                    ) : null}
                  </li>
                );
              })}
          </ul>

          {activeBatch.note ? (
            <p className="mt-4 flex gap-2 rounded-lg border border-accent/40 bg-accent/15 p-3 text-sm">
              <Info className="mt-0.5 size-4 shrink-0 text-accent-foreground" />
              <span>{activeBatch.note}</span>
            </p>
          ) : null}
        </aside>
      </div>

      <div className="mt-6 rounded-xl border border-border bg-card p-6">
        {myOrder ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              You've already booked <strong>{myOrder.litres} L</strong> on this batch (
              {myOrder.orderNo}).
            </p>
            <Button asChild variant="outline">
              <Link to="/app/my-orders">View my orders</Link>
            </Button>
          </div>
        ) : closedReason ? (
          <div>
            <p className="font-medium">Booking is closed</p>
            <p className="mt-1 text-sm text-muted-foreground">{closedReason}</p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Booking takes under a minute — stock updates the moment you confirm.
            </p>
            <Button asChild size="lg">
              <Link to="/app/order/new">Book Milk</Link>
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
