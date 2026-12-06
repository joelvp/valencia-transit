// Container healthcheck for Coolify: the Bun image has no curl/wget.
const port = process.env["PORT"] ?? "3000";

try {
  const res = await fetch(`http://localhost:${port}/health`, {
    signal: AbortSignal.timeout(3000),
  });
  process.exit(res.ok ? 0 : 1);
} catch {
  process.exit(1);
}
