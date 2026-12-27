export async function createTestApp() {
  const { buildApp } = await import("@/app.js");
  const app = buildApp();
  await app.ready();
  return app;
}
