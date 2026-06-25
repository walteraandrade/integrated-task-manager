import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import { DigestRoute } from "./routes/digest";

const rootRoute = createRootRoute({
  component: () => (
    <main>
      <Outlet />
    </main>
  ),
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/digest" });
  },
});

const digestRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/digest",
  component: DigestRoute,
});

const routeTree = rootRoute.addChildren([indexRoute, digestRoute]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
