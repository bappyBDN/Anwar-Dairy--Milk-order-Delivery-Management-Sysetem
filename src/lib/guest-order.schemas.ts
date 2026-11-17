// The guest order form: people who collect from a pickup point but have no company email or
// Employee ID. Shared by the page and the server; the server checks everything again.
import { z } from "zod";
import { ALLOWED_EMAIL_DOMAIN } from "./auth-constants";
import { ordinal } from "./floor";

/** Bangladeshi mobile numbers: 01XXXXXXXXX, optionally written with +88 / 88 in front. */
export function normalisePhone(raw: string): string {
  const digits = raw.replace(/[\s()-]/g, "");
  const local = digits.replace(/^\+?88(?=01)/, "");
  return local;
}
const BD_MOBILE = /^01[3-9]\d{8}$/;

/** Floors let to other organisations, named with the tenant; every other floor is AGI's own. */
const FLOOR_TENANTS: Record<number, string> = {
  2: "Pubali Islamic Banking",
  3: "City Insurance",
  4: "City Insurance",
  5: "Pubali Bank",
  7: "Pubali Bank",
};

/**
 * The floors of Baitul Hossain Building the guest form offers, each named with who occupies it,
 * stored as written ("5th Floor (Pubali Bank)") in orders.guest_floor. floorKey() reads the
 * number, so the name in brackets doesn't split a floor.
 */
export const GUEST_FLOORS = [
  "Ground Floor (AGI)",
  ...Array.from({ length: 15 }, (_, i) => {
    const n = i + 1;
    return `${ordinal(n)} Floor (${FLOOR_TENANTS[n] ?? "AGI"})`;
  }),
  "Dining Floor (AGI)",
] as [string, ...string[]];

/** Pickup points where guests are asked for their floor: Baitul Hossain Building (AGI). */
export function pickupPointNeedsFloor(pointName: string | undefined): boolean {
  return /baitul\s+hossain/i.test(pointName ?? "");
}

/**
 * The only pickup point employees book for: Baitul Hossain Building (AGI). Matched on the name,
 * not the address -- City Bank's address mentions Baitul Hossain Building too.
 */
export function isEmployeePickupPoint(pointName: string | undefined): boolean {
  return /baitul\s+hossain/i.test(pointName ?? "");
}

/**
 * The order guests see pickup points in: Baitul Hossain Building first, then People's Insurance,
 * then City Bank, then any other point by name.
 */
const PICKUP_POINT_ORDER = [/baitul\s+hossain/i, /people.?s\s+insurance/i, /city\s+bank/i];

export function pickupPointRank(pointName: string): number {
  const rank = PICKUP_POINT_ORDER.findIndex((re) => re.test(pointName));
  return rank === -1 ? PICKUP_POINT_ORDER.length : rank;
}

export const guestOrderInput = z.object({
  batchNo: z.string().trim().min(1).max(60),
  name: z.string().trim().min(2, "Enter your full name.").max(120, "Keep the name shorter."),
  phone: z
    .string()
    .trim()
    .max(20)
    .transform(normalisePhone)
    .refine((v) => BD_MOBILE.test(v), "Enter a mobile number like 01712345678."),
  // Optional: without one there is simply no emailed receipt.
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(200)
    .optional()
    .transform((v) => v || undefined)
    .refine((v) => !v || z.string().email().safeParse(v).success, "Enter a valid email address.")
    // Someone with a company address has an Employee ID too, and books through Book Milk.
    .refine(
      (v) => !v?.endsWith(`@${ALLOWED_EMAIL_DOMAIN}`),
      "This is a company address. Use Book Milk and sign in with your company account instead.",
    ),
  // Guests collect from a pickup point, so the form asks who they are rather than for an address,
  // and for their floor only at a multi-storey pickup point (pickupPointNeedsFloor). The server
  // enforces that rule once it knows the point's name.
  floor: z
    .union([z.enum(GUEST_FLOORS), z.literal("")], {
      errorMap: () => ({ message: "Choose your floor." }),
    })
    .optional()
    .transform((v) => v || undefined),
  profile: z
    .string()
    .trim()
    .min(1, "Enter a short description of yourself.")
    .max(200, "Keep the description under 200 characters."),
  deliveryPointId: z.string().trim().min(1, "Choose a pickup point.").max(60),
  litres: z.number().positive().max(1000).multipleOf(0.5, "Order in steps of 0.5 L."),
  // Guests aren't on payroll, so they pay cash at collection.
  paymentMethod: z.literal("Cash"),
});

export type GuestOrderInput = z.input<typeof guestOrderInput>;

/** What the guest page needs to know about the batch open right now. */
export interface GuestBookingInfo {
  batchNo: string;
  ratePerLitre: number;
  minLitres: number;
  maxLitres: number;
  remainingLitres: number;
  bookingCutoff: string;
  deliveryDate: string;
  deliveryWindow: string;
  points: { id: string; name: string; address: string }[];
}

export interface GuestOrderResult {
  orderNo: string;
  litres: number;
  amount: number;
  pointName: string;
  deliveryDate: string;
  deliveryWindow: string;
}
