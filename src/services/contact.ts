import {
  CONTACT_POST_URL,
  DEVELOPER_CONTACT_EMAIL,
  FEEDBACK_POST_URL,
} from "@/config/contact";

const REQUEST_TIMEOUT_MS = 10000;

export interface FeedbackInput {
  message: string;
}

export interface ContactInput {
  email: string;
  message: string;
}

export async function submitFeedback(input: FeedbackInput): Promise<void> {
  const message = input.message.trim();
  if (!message) {
    throw new Error("feedback message is required");
  }
  await postJson(FEEDBACK_POST_URL, {
    kind: "feedback",
    message,
    submittedAt: new Date().toISOString(),
  });
}

export async function submitContact(input: ContactInput): Promise<void> {
  const email = input.email.trim();
  const message = input.message.trim();
  if (!isValidEmail(email)) {
    throw new Error("valid email is required");
  }
  if (!message) {
    throw new Error("contact message is required");
  }
  await postJson(CONTACT_POST_URL, {
    kind: "contact",
    to: DEVELOPER_CONTACT_EMAIL,
    replyTo: email,
    message,
    submittedAt: new Date().toISOString(),
  });
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

async function postJson(url: string, body: unknown): Promise<void> {
  const endpoint = parseHttpsUrl(url);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint.toString(), {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(`contact request failed: ${response.status}`);
    }
  } finally {
    clearTimeout(timeoutId);
  }
}

function parseHttpsUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== "https:") {
    throw new Error("contact endpoint must use https");
  }
  return url;
}
