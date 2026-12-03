import type { Instrumentation } from "next";

/** Every uncaught server error (pages, server actions, route handlers) is reported once, without personal data. */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const { reportError } = await import("@/server/observability");
  await reportError(err, { where: `${context.routeType}:${context.routePath}`, path: request.path, method: request.method });
};
