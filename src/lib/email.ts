export type OutboundEmail = {
  to: string;
  subject: string;
  text: string;
};

export type EmailSendResult = {
  delivered: boolean;
  skipped: boolean;
};

export function emailConfigFromEnv(env: {
  EMAIL_FROM?: string;
  RESEND_API_KEY?: string;
}): {
  from: string;
  apiKey: string;
} | null {
  const from = env.EMAIL_FROM?.trim() || "";
  const apiKey = env.RESEND_API_KEY?.trim() || "";
  if (!from || !apiKey) return null;
  return { from, apiKey };
}

function currentEmailEnv(): {
  EMAIL_FROM?: string;
  RESEND_API_KEY?: string;
} {
  return {
    EMAIL_FROM: process.env.EMAIL_FROM,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
  };
}

export function emailConfigured(): boolean {
  return emailConfigFromEnv(currentEmailEnv()) !== null;
}

/**
 * Sends through Resend when EMAIL_FROM and RESEND_API_KEY are set.
 * Unconfigured environments no-op so local and CI runs do not fail.
 */
export async function sendEmail(message: OutboundEmail): Promise<EmailSendResult> {
  const config = emailConfigFromEnv(currentEmailEnv());
  if (!config) {
    console.info("[email] skipped; EMAIL_FROM or RESEND_API_KEY is unset", {
      subject: message.subject,
    });
    return { delivered: false, skipped: true };
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: config.from,
      to: [message.to],
      subject: message.subject,
      text: message.text,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Email provider error ${res.status}: ${body.slice(0, 300)}`);
  }
  return { delivered: true, skipped: false };
}
