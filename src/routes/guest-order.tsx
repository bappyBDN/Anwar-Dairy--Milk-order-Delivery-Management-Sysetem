import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CheckCircle2,
  Info,
  Loader2,
  MapPin,
  Milk,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import logoUrl from "@/assets/anwar-organic-logo.png";
import aglLogoUrl from "@/assets/agl_logo.png";
import { AuthHeading, AuthShell, FieldError } from "@/components/auth/AuthShell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LiveBatchCard } from "@/components/landing/LiveBatchCard";
import {
  guestBookingInfoFn,
  placeGuestOrderFn,
  publicBatchStatusFn,
} from "@/functions/public.functions";
import type { PublicBatchStatus } from "@/server/public-batch.server";
import {
  GUEST_FLOORS,
  guestOrderInput,
  pickupPointNeedsFloor,
  type GuestBookingInfo,
  type GuestOrderResult,
} from "@/lib/guest-order.schemas";

export const Route = createFileRoute("/guest-order")({
  head: () => ({
    meta: [
      { title: "Order Milk — Anwar Organic" },
      { name: "description", content: "Order natural whole milk from today's batch." },
    ],
  }),
  // The form's own batch details, and the landing page's live view of the same batch for the card
  // at the top. Either failing just leaves that part out.
  loader: async () => {
    const [batch, live] = await Promise.all([
      guestBookingInfoFn().catch(() => null as GuestBookingInfo | null),
      publicBatchStatusFn().catch(() => null as PublicBatchStatus | null),
    ]);
    return { batch, live };
  },
  component: GuestOrderPage,
});

type Field = "name" | "phone" | "email" | "floor" | "profile" | "deliveryPointId" | "litres";

/** A small heading over each group of fields: Your details, Pickup, Order. */
function SectionTitle({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 border-b border-border pb-2">
      <span className="flex size-7 items-center justify-center rounded-md bg-primary/10 text-primary">
        <Icon className="size-4" />
      </span>
      <h2 className="text-xs font-semibold uppercase tracking-wider text-primary-deep">
        {children}
      </h2>
    </div>
  );
}

const dhakaDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium" });

function GuestOrderPage() {
  const { batch, live } = Route.useLoaderData();
  const [form, setForm] = useState({
    name: "",
    phone: "",
    email: "",
    floor: "",
    profile: "",
    deliveryPointId: "",
    litres: batch ? String(batch.minLitres) : "1",
    paymentMethod: "Cash" as const,
  });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [placed, setPlaced] = useState<GuestOrderResult | null>(null);

  if (!batch) {
    return (
      <AuthShell width="wide">
        <AuthHeading
          title="No batch is open right now"
          description="Guest orders open when today's batch is published. Please check back later."
        />
        <Button asChild variant="outline" className="w-full">
          <Link to="/">Back to home</Link>
        </Button>
      </AuthShell>
    );
  }

  const maxLitres = Math.min(batch.maxLitres, batch.remainingLitres);
  const soldOut = maxLitres < batch.minLitres;
  const litres = Number(form.litres) || 0;
  const point = batch.points.find((p) => p.id === form.deliveryPointId);
  const needsFloor = pickupPointNeedsFloor(point?.name);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  }

  // The floor is only asked at Baitul Hossain Building, so changing point clears it.
  function choosePoint(id: string) {
    setForm((f) => ({ ...f, deliveryPointId: id, floor: "" }));
    setErrors(({ deliveryPointId: _point, floor: _floor, ...rest }) => rest);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!batch) return;
    setMessage(null);
    const candidate = {
      batchNo: batch.batchNo,
      name: form.name,
      phone: form.phone,
      email: form.email,
      floor: form.floor,
      profile: form.profile,
      deliveryPointId: form.deliveryPointId,
      litres,
      paymentMethod: form.paymentMethod,
    };
    const checked = guestOrderInput.safeParse(candidate);
    const next: Partial<Record<Field, string>> = {};
    if (!checked.success) {
      for (const issue of checked.error.issues) {
        const key = issue.path[0] as Field;
        next[key] ??= issue.message;
      }
    }
    if (litres < batch.minLitres || litres > maxLitres) {
      next.litres = `Choose between ${batch.minLitres} and ${maxLitres} L.`;
    }
    if (!form.deliveryPointId) next.deliveryPointId = "Choose a pickup point.";
    if (needsFloor && !form.floor) next.floor = "Choose your floor.";
    if (Object.keys(next).length) {
      setErrors(next);
      setMessage("Please fix the highlighted fields.");
      return;
    }

    setSubmitting(true);
    try {
      setPlaced(await placeGuestOrderFn({ data: candidate }));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Your order couldn't be placed.");
    } finally {
      setSubmitting(false);
    }
  }

  if (placed) {
    return (
      <AuthShell width="wide">
        <div className="text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <CheckCircle2 className="size-6" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold">Order received</h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Your order number is <strong className="text-foreground">{placed.orderNo}</strong>. The
            head office coordinator confirms it before collection.
            {form.email.trim() ? ` A copy was sent to ${form.email.trim()}.` : ""}
          </p>
        </div>
        <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-lg border border-border bg-secondary/50 p-4 text-sm">
          <dt className="text-muted-foreground">Quantity</dt>
          <dd>{placed.litres} L</dd>
          <dt className="text-muted-foreground">Amount</dt>
          <dd>Tk {placed.amount}</dd>
          <dt className="text-muted-foreground">Pickup point</dt>
          <dd>{placed.pointName}</dd>
          <dt className="text-muted-foreground">Collect on</dt>
          <dd>
            {dhakaDate(placed.deliveryDate)}, {placed.deliveryWindow}
          </dd>
          <dt className="text-muted-foreground">Payment</dt>
          <dd>{form.paymentMethod} at collection</dd>
        </dl>
        <p className="mt-4 text-center text-xs text-muted-foreground">
          Quote the order number when you collect.
        </p>
        <Button asChild variant="outline" className="mt-6 w-full">
          <Link to="/">Back to home</Link>
        </Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell width="wide" hideLogo>
      {/* Branded header: the Anwar Organic and Anwar Group logos either side of the title. It is
          white, like the logos' own backgrounds (the group logo is a JPEG on pure white), so both
          sit straight on it with no box around them; the brand green is the strip along the top.
          It bleeds to the card's edges, so it undoes the card's padding. */}
      <div className="-mx-6 -mt-6 mb-6 overflow-hidden rounded-t-xl border-b border-border bg-card sm:-mx-8 sm:-mt-8">
        <div aria-hidden="true" className="h-1.5 bg-gradient-to-r from-primary-deep to-primary" />
        <div className="flex items-center gap-4 px-6 py-4 sm:px-8">
          <Link to="/" className="shrink-0">
            <img
              src={logoUrl}
              alt="Anwar Organic"
              width={83}
              height={80}
              className="h-16 w-auto sm:h-20"
            />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-xl font-bold text-primary-deep sm:text-2xl">
              Order Natural Whole Milk
            </h1>
            <p className="text-sm text-muted-foreground">Anwar Organic Dairy Farm</p>
            <span className="mt-2 inline-block rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-foreground">
              An Anwar Group Initiative
            </span>
          </div>
          <img
            src={aglLogoUrl}
            alt="Anwar Group"
            width={512}
            height={390}
            className="h-14 w-auto shrink-0 sm:h-20"
          />
        </div>
      </div>

      {/* The same batch card as the landing page hero: litres left, rate, closing time and
          delivery, in place of a heading and a line of batch details. */}
      {live ? (
        <div className="mb-6">
          <LiveBatchCard batch={live} compact ignoreCutoff />
        </div>
      ) : null}

      {message ? (
        <Alert variant="destructive" className="mb-5">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      ) : null}

      {soldOut ? (
        <Alert className="mb-5">
          <AlertDescription>This batch is fully booked. Please try the next one.</AlertDescription>
        </Alert>
      ) : null}

      <form className="space-y-4" onSubmit={submit} noValidate>
        <SectionTitle icon={UserRound}>Your details</SectionTitle>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="guest-name">Full Name</Label>
            <Input
              id="guest-name"
              value={form.name}
              autoComplete="name"
              placeholder="Enter your full name"
              onChange={(e) => set("name", e.target.value)}
              className={errors.name ? "border-destructive" : ""}
            />
            <FieldError message={errors.name} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="guest-profile">Profile Description</Label>
            <Input
              id="guest-profile"
              value={form.profile}
              placeholder="e.g. Director/GM, AOPL/Executive, ACSL/Accounts/Office Assistant/Outsider"
              onChange={(e) => set("profile", e.target.value)}
              className={errors.profile ? "border-destructive" : ""}
            />
            <FieldError message={errors.profile} />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="guest-phone">Phone Number</Label>
            <Input
              id="guest-phone"
              type="tel"
              inputMode="tel"
              value={form.phone}
              autoComplete="tel"
              placeholder="01712345678"
              onChange={(e) => set("phone", e.target.value)}
              className={errors.phone ? "border-destructive" : ""}
            />
            <FieldError message={errors.phone} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="guest-email">
              Personal Email <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input
              id="guest-email"
              type="email"
              value={form.email}
              autoComplete="email"
              placeholder="you@example.com"
              onChange={(e) => set("email", e.target.value)}
              className={errors.email ? "border-destructive" : ""}
            />
            {errors.email ? (
              <FieldError message={errors.email} />
            ) : (
              <p className="text-xs text-muted-foreground">
                Add one to get your order confirmation by email.
              </p>
            )}
          </div>
        </div>

        <div className="pt-2">
          <SectionTitle icon={MapPin}>Pickup</SectionTitle>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className={needsFloor ? "space-y-2" : "space-y-2 sm:col-span-2"}>
            <Label htmlFor="guest-point">Pickup Point</Label>
            <Select value={form.deliveryPointId} onValueChange={choosePoint}>
              <SelectTrigger
                id="guest-point"
                className={errors.deliveryPointId ? "border-destructive" : ""}
              >
                <SelectValue placeholder="Select pickup point" />
              </SelectTrigger>
              <SelectContent>
                {batch.points.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.deliveryPointId ? (
              <FieldError message={errors.deliveryPointId} />
            ) : point?.address ? (
              <p className="text-xs text-muted-foreground">{point.address}</p>
            ) : null}
          </div>
          {needsFloor ? (
            <div className="space-y-2">
              <Label htmlFor="guest-floor">Floor</Label>
              <Select value={form.floor} onValueChange={(v) => set("floor", v)}>
                <SelectTrigger
                  id="guest-floor"
                  className={errors.floor ? "border-destructive" : ""}
                >
                  <SelectValue placeholder="Select floor" />
                </SelectTrigger>
                <SelectContent>
                  {GUEST_FLOORS.map((f) => (
                    <SelectItem key={f} value={f}>
                      {f}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError message={errors.floor} />
            </div>
          ) : null}
        </div>

        <div className="pt-2">
          <SectionTitle icon={Milk}>Order</SectionTitle>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="guest-litres">Quantity (litres)</Label>
            <Input
              id="guest-litres"
              type="number"
              inputMode="decimal"
              min={batch.minLitres}
              max={Math.max(batch.minLitres, maxLitres)}
              step={0.5}
              value={form.litres}
              onChange={(e) => set("litres", e.target.value)}
              className={errors.litres ? "border-destructive" : ""}
            />
            {errors.litres ? (
              <FieldError message={errors.litres} />
            ) : (
              <p className="text-xs text-muted-foreground">
                {batch.minLitres}–{Math.max(batch.minLitres, maxLitres)} L · Tk {batch.ratePerLitre}{" "}
                per litre
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="guest-payment">Payment at Collection</Label>
            <Select value={form.paymentMethod}>
              <SelectTrigger id="guest-payment">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Cash">Cash</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-accent/50 bg-accent/15 px-4 py-3">
          <span className="text-sm text-muted-foreground">
            Total{litres > 0 ? ` (${litres} L × Tk ${batch.ratePerLitre})` : ""}
          </span>
          <span className="font-display text-xl font-bold text-primary-deep">
            Tk {litres > 0 ? litres * batch.ratePerLitre : 0}
          </span>
        </div>

        <div className="flex gap-3 rounded-lg border border-l-4 border-primary/30 border-l-primary bg-primary/10 p-4 text-sm text-primary-deep">
          <Info className="mt-0.5 size-5 shrink-0 text-primary" />
          <p>
            <strong>Note:</strong> An Anwar Organic representative will visit you shortly to collect
            payment and deliver the products at your convenience.
          </p>
        </div>

        <Button type="submit" className="w-full" size="lg" disabled={submitting || soldOut}>
          {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
          Place Order
          {submitting ? null : <ArrowRight className="size-4" />}
        </Button>

        <p className="text-center text-sm text-muted-foreground">
          Have a company email?{" "}
          <Link to="/login" className="font-medium text-primary hover:underline">
            Sign in to Book Milk
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
