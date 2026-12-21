export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ChatMeta {
  provider: string;
  model: string;
  route: string;
  route_reason?: string;
}

const API_BASE_URL = (process.env.NEXT_PUBLIC_JARVIS_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

export async function streamAssistantResponse(
  messages: ChatMessage[],
  handlers: {
    onMeta: (meta: ChatMeta) => void;
    onDelta: (text: string) => void;
  },
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/v1/assistant/respond`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ messages }),
    signal,
  });

  if (!response.ok) {
    let detail = `JARVIS backend returned HTTP ${response.status}.`;
    try {
      const body = (await response.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      // Keep the HTTP status message when the server response is not JSON.
    }
    throw new Error(detail);
  }

  if (!response.body) throw new Error("The JARVIS backend returned an empty response stream.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let completed = false;

  const processFrame = (frame: string) => {
    const data = frame
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("\n");
    if (!data) return;

    const event = JSON.parse(data) as {
      type?: string;
      text?: string;
      message?: string;
      provider?: string;
      model?: string;
      route?: string;
      route_reason?: string;
    };

    if (event.type === "meta") {
      handlers.onMeta({
        provider: event.provider || "Mayson Router",
        model: event.model || "Unknown model",
        route: event.route || "default",
        route_reason: event.route_reason,
      });
    } else if (event.type === "delta" && event.text) {
      handlers.onDelta(event.text);
    } else if (event.type === "error") {
      throw new Error(event.message || "Mayson Router request failed.");
    } else if (event.type === "done") {
      completed = true;
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, "\n");
      let boundary = buffer.indexOf("\n\n");
      while (boundary >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        processFrame(frame);
        boundary = buffer.indexOf("\n\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) processFrame(buffer);
  } finally {
    reader.releaseLock();
  }

  if (!completed) throw new Error("The Mayson Router stream ended before completion.");
}
