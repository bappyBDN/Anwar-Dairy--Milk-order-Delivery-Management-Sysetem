import type { Role } from "./types";

export const ALLOWED_EMAIL_DOMAIN = "anwargroup.net";
export const EMAIL_PLACEHOLDER = "name@anwargroup.net";
export const DOB_HELPER = "Date of birth used for verified reset password";

export type RoleValue =
  | "employee"
  | "factory_operator"
  | "head_office_coordinator"
  | "system_admin"
  | "production_head"
  | "super_admin";

/** Where a session was started. Employee-portal sessions only ever act as an employee. */
export type Portal = "employee" | "staff";

export const ROLE_VALUES: RoleValue[] = [
  "employee",
  "factory_operator",
  "head_office_coordinator",
  "system_admin",
  "production_head",
  "super_admin",
];

/** Roles that sign in through the staff portal. */
export const STAFF_ROLES: RoleValue[] = [
  "factory_operator",
  "head_office_coordinator",
  "system_admin",
  "production_head",
  "super_admin",
];

/** Roles a Super Admin can invite (Super Admins themselves are bootstrapped, not invited). */
export type InvitableRole =
  | "factory_operator"
  | "head_office_coordinator"
  | "system_admin"
  | "production_head";

export const INVITABLE_ROLES: { value: InvitableRole; label: string; description: string }[] = [
  {
    value: "factory_operator",
    label: "Factory Operator",
    description: "Creates and publishes the daily milk batch.",
  },
  {
    value: "head_office_coordinator",
    label: "Head Office Coordinator",
    description: "Confirms orders and records collections.",
  },
  {
    value: "system_admin",
    label: "System Admin",
    description: "Manages the employee directory, delivery points and settings.",
  },
  {
    value: "production_head",
    label: "Production Head",
    description: "Tracks production revenue and expenses for Anwar Organic.",
  },
];

/** Every role with its display label, for filters and badges. */
export const ALL_ROLES: { value: RoleValue; label: string }[] = [
  { value: "employee", label: "Employee" },
  { value: "factory_operator", label: "Factory Operator" },
  { value: "head_office_coordinator", label: "Head Office Coordinator" },
  { value: "system_admin", label: "System Admin" },
  { value: "production_head", label: "Production Head" },
  { value: "super_admin", label: "Super Admin" },
];

/** @deprecated Sign-in no longer picks a role; kept for existing filters. */
export const SIGNIN_ROLES = ALL_ROLES.filter((r) => r.value !== "super_admin");

/**
 * The business units the account creation form offers, in the order they are shown.
 *
 * These codes are foreign keys: the same list lives in the business_units table, and a request is
 * rejected if a code here isn't there. Migration 0006 is the other half -- change one and change
 * the other, or the form will offer a unit the database won't accept.
 */
export const BUSINESS_UNITS = [
  { code: "ACL", label: "Anwar Cement Limited" },
  { code: "ACSL", label: "Anwar Cement Sheet Limited" },
  { code: "AIL", label: "Anwar Ispat Limited" },
  { code: "AGL", label: "Anwar Galvanizing Limited" },
  { code: "AOPL", label: "A-One Polymer Limited" },
  { code: "ATXL", label: "Anwar Textile" },
  { code: "ALML", label: "Anwar Landmark" },
  { code: "AJSML", label: "Anwar Jute Spinning Mills Limited" },
  { code: "ATECH", label: "Anwar Technologies" },
  { code: "AORG", label: "Anwar Organic" },
];

export const OFFICES = [{ code: "AGI_HO", label: "AGI Head Office" }];

export const ROLE_HOME: Record<RoleValue, string> = {
  employee: "/app/offer",
  factory_operator: "/app/operator",
  // Orders, since confirming a request is the whole of the job now that it settles the order.
  head_office_coordinator: "/app/orders",
  // Employees: accounts are created by the people who hold them now, so there are no requests to
  // land on, and signing in onto a page the sidebar doesn't list leaves nothing highlighted.
  system_admin: "/app/admin/employees",
  production_head: "/app/production-head",
  super_admin: "/app/admin/team",
};

/**
 * What the landing page's call to action says once someone is signed in. It points at the same
 * place as ROLE_HOME, so the button names where it is actually going.
 */
export const ROLE_HOME_LABEL: Record<RoleValue, string> = {
  // An employee's home is the day's offer, and booking from it is the thing they came to do, so
  // the button names that rather than a dashboard they don't think of themselves as having.
  employee: "See today's offer",
  // Every other role names its own workspace. "Admin console" stood for two different roles at
  // once, and "Fulfillment" named a page without saying whose it was -- so a System Admin and a
  // Super Admin were offered the same words for different places.
  factory_operator: "Operator dashboard",
  head_office_coordinator: "Coordinator dashboard",
  system_admin: "System Admin dashboard",
  production_head: "Production Head dashboard",
  super_admin: "Super Admin dashboard",
};

export const ROLE_PRECEDENCE: RoleValue[] = [
  "super_admin",
  "system_admin",
  "production_head",
  "head_office_coordinator",
  "factory_operator",
  "employee",
];

/** The label each role code has in the app screens. */
export const ROLE_LABEL: Record<RoleValue, Role> = {
  employee: "Employee",
  factory_operator: "Factory Operator",
  head_office_coordinator: "Head Office Coordinator",
  system_admin: "System Admin",
  production_head: "Production Head",
  super_admin: "Super Admin",
};

export const pickDefaultRole = (roles: string[]): RoleValue =>
  ROLE_PRECEDENCE.find((r) => roles.includes(r)) ?? "employee";

export const roleLabel = (v: string) => ROLE_LABEL[v as RoleValue] ?? v;

export const buLabel = (code: string) => BUSINESS_UNITS.find((b) => b.code === code)?.label ?? code;

export const isRoleValue = (v: unknown): v is RoleValue =>
  typeof v === "string" && (ROLE_VALUES as string[]).includes(v);

export const isStaffRole = (v: string) => (STAFF_ROLES as string[]).includes(v);
