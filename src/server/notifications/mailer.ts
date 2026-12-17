/**
 * Proveedores de correo. «log» registra en consola (desarrollo). «graph» envía mediante Microsoft Graph
 * (sendMail) con credenciales de aplicación (client credentials) autorizadas por Elemento.
 */
export interface Mailer { send(to: string, subject: string, body: string): Promise<void> }

class LogMailer implements Mailer {
  async send(to: string, subject: string, body: string) {
    console.log(`[correo] Para: ${to}\n  Asunto: ${subject}\n  ${body.replace(/\n/g, "\n  ")}`);
  }
}

class GraphMailer implements Mailer {
  private token?: { value: string; exp: number };
  constructor(private cfg: { tenant: string; clientId: string; secret: string; from: string }) {}
  private async getToken() {
    if (this.token && this.token.exp > Date.now() + 60_000) return this.token.value;
    const res = await fetch(`https://login.microsoftonline.com/${this.cfg.tenant}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: this.cfg.clientId, client_secret: this.cfg.secret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`Graph token: HTTP ${res.status}`);
    const j = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
    return j.access_token;
  }
  async send(to: string, subject: string, body: string) {
    const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(this.cfg.from)}/sendMail`, {
      method: "POST",
      headers: { authorization: `Bearer ${await this.getToken()}`, "content-type": "application/json" },
      body: JSON.stringify({ message: { subject, body: { contentType: "Text", content: body }, toRecipients: [{ emailAddress: { address: to } }] }, saveToSentItems: false }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`Graph sendMail: HTTP ${res.status} ${await res.text().catch(() => "")}`);
  }
}

export function getMailer(): Mailer {
  if (process.env.MAIL_PROVIDER === "graph") {
    const { GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET, MAIL_FROM } = process.env;
    if (!GRAPH_TENANT_ID || !GRAPH_CLIENT_ID || !GRAPH_CLIENT_SECRET || !MAIL_FROM) throw new Error("Configuración de Microsoft Graph incompleta");
    return new GraphMailer({ tenant: GRAPH_TENANT_ID, clientId: GRAPH_CLIENT_ID, secret: GRAPH_CLIENT_SECRET, from: MAIL_FROM });
  }
  return new LogMailer();
}
