// Liveness for the container's health check: the server is up and answering.
// It does not call the gateway, so a backend outage doesn't restart the web app.
export function GET() {
  return Response.json({ success: true, message: "ok" });
}
