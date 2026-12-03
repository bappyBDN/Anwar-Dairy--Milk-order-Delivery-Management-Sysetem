import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { RecordFormsProvider } from "@/components/production-head/record-dialog";
import { ProductionHeadProvider } from "@/context/production-head";
import { SpanProvider } from "@/context/production-head-span";
import { getProductionHeadDataFn } from "@/functions/production-head.functions";

export const Route = createFileRoute("/app/production-head")({
  // The session cookie travels with the SSR request, so this guard works on the server.
  beforeLoad: ({ context, location }) => {
    if (!context.auth) {
      throw redirect({ to: "/login", search: { redirect: location.href } });
    }
    const allowed = context.auth.roles.some((r) => r === "production_head" || r === "super_admin");
    if (!allowed) throw redirect({ to: "/app" });
  },
  loader: () => getProductionHeadDataFn(),
  component: ProductionHeadLayout,
});

function ProductionHeadLayout() {
  const data = Route.useLoaderData();
  return (
    <ProductionHeadProvider initial={data}>
      <SpanProvider>
        <RecordFormsProvider>
          <Outlet />
        </RecordFormsProvider>
      </SpanProvider>
    </ProductionHeadProvider>
  );
}
